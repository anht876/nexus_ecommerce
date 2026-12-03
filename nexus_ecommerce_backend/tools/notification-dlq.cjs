#!/usr/bin/env node
/**
 * Notification Service DLQ inspection and replay CLI (NEB-77).
 *
 * CLI-only on purpose: the Gateway has no notification route yet and the SRS
 * defines no DLQ privilege, so no HTTP endpoint is added and no privilege is
 * invented. Access control is the shell account that runs this tool, plus an
 * explicit confirmation flag for anything that mutates the broker.
 *
 * Commands
 *   queues                                 DLQ list of this service with depth
 *   list       --queue <name> [--limit N]  peek messages (non destructive)
 *   replay     --queue <name> --event-id <uuid> --yes
 *   replay-all --queue <name> --yes [--limit N]
 *   metrics                                DLQ depth summary
 *
 * Global options: --broker-url <amqp url>, --json, --limit N, --yes
 *
 * Safety properties
 * - `list` never removes anything: every message taken with basic.get is
 *   nack(requeue=true) before the command returns. Requeueing can change the
 *   order inside the DLQ, which is allowed: consumers must not rely on message
 *   order (CLAUDE.md).
 * - `replay`/`replay-all` republish the ORIGINAL bytes to `nexus.events` on a
 *   confirm channel and only ack the DLQ message after the broker confirmed the
 *   republish, so a message can never be dropped by a failed replay.
 * - Replay keeps `eventId` unchanged and resets the retry counter, adding replay
 *   metadata headers. Consumers stay idempotent through
 *   processed_messages UNIQUE (message_id, consumer_name): replaying an event
 *   that was already handled is a no-op at the consumer, never a duplicate side
 *   effect.
 * - The routing key is rebuilt from the event DEFINITION domain (the same
 *   domain/event map the topology setup script uses), never from the envelope
 *   producer: they differ (identity-service -> user) and system events map to
 *   `system`.
 * - Refuses to replay when NODE_ENV=production.
 * - Printed payloads are masked with the project masking policy, and the broker
 *   URL is printed without its credentials. Raw tokens, passwords, emails,
 *   phone numbers, addresses and id numbers never reach the terminal.
 *
 * KEEP IN SYNC: the domain map comes from tools/setup-topology.cjs (itself
 * drift-guarded against libs/rabbitmq/src/topology.ts), and the masking patterns
 * mirror apps/notification-service/src/event-log/event-log-masking.ts (guarded by
 * apps/notification-service/src/dlq/dlq-cli.spec.ts).
 */
const path = require('node:path');
const amqp = require('amqplib');
const {
  ALL_EVENTS,
  CONSUMERS,
  DLQ_ROUTING_KEY,
  EXCHANGE_EVENTS,
  dlqQueue,
} = require('./setup-topology.cjs');

const SERVICE = 'notification-service';
const DEFAULT_LIMIT = 50;
const MASK = '[REDACTED]';

/** Same header name the @nexus/rabbitmq consumer uses to count retries. */
const RETRY_COUNT_HEADER = 'x-retry-count';
const DEAD_LETTER_REASON_HEADER = 'x-dead-letter-reason';

const REPLAY_HEADER_COUNT = 'x-replay-count';
const REPLAY_HEADER_AT = 'x-replayed-at';
const REPLAY_HEADER_FROM = 'x-replayed-from';
const REPLAY_HEADER_ORIGINAL_REASON = 'x-original-dead-letter-reason';
const REPLAY_HEADER_BY = 'x-replayed-by';
const REPLAY_ACTOR = 'notification-dlq-cli';

/** Masking policy: @nexus/event-bus patterns plus the personal-data fields. */
const SENSITIVE_FIELD_PATTERNS = [
  /^password/i,
  /password$/i,
  /password_hash/i,
  /passwordHash/i,
  /^secret$/i,
  /^token$/i,
  /access_token/i,
  /accessToken/i,
  /refresh_token/i,
  /refreshToken/i,
  /reset_token/i,
  /resetToken/i,
  /reset_token_encrypted/i,
  /resetTokenEncrypted/i,
  /private_key/i,
  /privateKey/i,
  /card_number/i,
  /cardNumber/i,
  /^cvv$/i,
  /^cvc$/i,
  /^pin$/i,
  /identity_number_ciphertext/i,
  /identityNumberCiphertext/i,
  // Project policy extras (mirrors event-log-masking.ts).
  /email/i,
  /phone/i,
  /mobile/i,
  /address/i,
  /date.?of.?birth/i,
  /birth.?date/i,
  /^dob$/i,
  /id.?number/i,
  /identity.?number/i,
  /national.?id/i,
  /authorization/i,
];

class UsageError extends Error {}
class NotFoundError extends Error {}
class RefusedError extends Error {}

function isSensitiveField(name) {
  return SENSITIVE_FIELD_PATTERNS.some((pattern) => pattern.test(name));
}

function maskValue(target) {
  if (target === null || typeof target !== 'object') return target;
  if (Array.isArray(target)) return target.map(maskValue);
  const out = {};
  for (const [key, value] of Object.entries(target)) {
    if (isSensitiveField(key)) out[key] = MASK;
    else if (value && typeof value === 'object') out[key] = maskValue(value);
    else out[key] = value;
  }
  return out;
}

/** Removes credentials from an AMQP URL before printing it. */
function maskBrokerUrl(url) {
  return String(url).replace(/\/\/[^/@]+@/, '//[REDACTED]@');
}

/** eventType -> routing-key domain, from the topology setup script. */
const EVENT_DOMAINS = (() => {
  const map = new Map();
  for (const group of ALL_EVENTS) {
    for (const eventType of group.events) map.set(eventType, group.domain);
  }
  return map;
})();

function serviceDlqQueues() {
  return CONSUMERS.filter((entry) => entry.service === SERVICE).map((entry) =>
    dlqQueue(entry.queue),
  );
}

/** Accepts either a DLQ name or its source queue name. */
function normalizeDlqName(value) {
  const trimmed = String(value).trim();
  return trimmed.endsWith('.dlq') ? trimmed : dlqQueue(trimmed);
}

function parseArgs(argv) {
  const args = { _: [], limit: DEFAULT_LIMIT, json: false, yes: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--json') args.json = true;
    else if (token === '--yes' || token === '-y') args.yes = true;
    else if (token === '--queue') args.queue = argv[(i += 1)];
    else if (token === '--event-id') args.eventId = argv[(i += 1)];
    else if (token === '--limit') {
      args.limit = Number.parseInt(argv[(i += 1)], 10);
    } else if (token === '--broker-url') args.brokerUrl = argv[(i += 1)];
    else if (token.startsWith('--'))
      throw new UsageError(`unknown option ${token}`);
    else args._.push(token);
  }
  if (!Number.isInteger(args.limit) || args.limit < 1)
    args.limit = DEFAULT_LIMIT;
  return args;
}

function tryParseEnvelope(message) {
  try {
    const parsed = JSON.parse(message.content.toString('utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function headerNumber(headers, name) {
  const raw = headers ? headers[name] : undefined;
  const value = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function describeMessage(message, index) {
  const envelope = tryParseEnvelope(message);
  const headers = message.properties.headers || {};
  return {
    index,
    parseable: envelope !== null,
    eventId: envelope ? envelope.eventId : null,
    eventType: envelope ? envelope.eventType : null,
    eventVersion: envelope ? envelope.eventVersion : null,
    producer: envelope ? envelope.producer : null,
    timestamp: envelope ? envelope.timestamp : null,
    traceId: envelope ? envelope.traceId : null,
    deadLetterReason: headers[DEAD_LETTER_REASON_HEADER] ?? null,
    retryCount: headerNumber(headers, RETRY_COUNT_HEADER),
    replayCount: headerNumber(headers, REPLAY_HEADER_COUNT),
    bytes: message.content.length,
    // Masked: safe to print.
    payload: envelope ? maskValue(envelope.payload) : null,
  };
}

/** Headers of a replayed copy: retry counter reset, replay metadata added. */
function replayHeaders(message, queue) {
  const headers = Object.assign({}, message.properties.headers);
  const previousReplays = headerNumber(headers, REPLAY_HEADER_COUNT);
  const originalReason = headers[DEAD_LETTER_REASON_HEADER];
  delete headers[RETRY_COUNT_HEADER];
  delete headers[DEAD_LETTER_REASON_HEADER];
  if (originalReason !== undefined) {
    headers[REPLAY_HEADER_ORIGINAL_REASON] = originalReason;
  }
  headers[REPLAY_HEADER_COUNT] = previousReplays + 1;
  headers[REPLAY_HEADER_AT] = new Date().toISOString();
  headers[REPLAY_HEADER_FROM] = queue;
  headers[REPLAY_HEADER_BY] = REPLAY_ACTOR;
  return headers;
}

function routingKeyFor(envelope) {
  const domain = EVENT_DOMAINS.get(envelope.eventType);
  if (!domain) {
    throw new RefusedError(
      `eventType "${envelope.eventType}" has no domain in the topology event map; refusing to guess a routing key.`,
    );
  }
  return `${domain}.${envelope.eventType}`;
}

/** Republishes the original bytes and waits for the broker confirm. */
async function publishReplay(confirmChannel, message, envelope, queue) {
  const routingKey = routingKeyFor(envelope);
  confirmChannel.publish(EXCHANGE_EVENTS, routingKey, message.content, {
    persistent: true,
    contentType: 'application/json',
    headers: replayHeaders(message, queue),
  });
  // Wait for the confirm BEFORE the DLQ message is acked by the caller.
  await confirmChannel.waitForConfirms();
  return routingKey;
}

/** Takes up to `limit` messages; the caller must requeue or ack every one. */
async function takeMessages(channel, queue, limit) {
  const taken = [];
  for (let i = 0; i < limit; i += 1) {
    const message = await channel.get(queue, { noAck: false });
    if (!message) break;
    taken.push(message);
  }
  return taken;
}

function requeueAll(channel, messages) {
  // Reverse so the original relative order is preserved as far as a requeue can.
  for (const message of [...messages].reverse()) {
    try {
      channel.nack(message, false, true);
    } catch {
      // Channel already closed: the broker requeues unacked messages itself.
    }
  }
}

async function withConnection(brokerUrl, run) {
  const connection = await amqp.connect(brokerUrl);
  // Keep an unexpected socket error from crashing the process before the
  // command's own error handling reports it.
  connection.on('error', () => {});
  try {
    return await run(connection);
  } finally {
    await connection.close().catch(() => undefined);
  }
}

async function assertDlqExists(channel, queue) {
  try {
    return await channel.checkQueue(queue);
  } catch {
    throw new NotFoundError(
      `DLQ "${queue}" does not exist on this broker. Run "npm run rabbitmq:setup" first, or check --queue / --broker-url.`,
    );
  }
}

// ------------------------------------------------------------------ commands

async function commandQueues(args) {
  const queues = args.queue
    ? [normalizeDlqName(args.queue)]
    : serviceDlqQueues();
  return withConnection(args.brokerUrl, async (connection) => {
    const rows = [];
    for (const queue of queues) {
      // A fresh channel per queue: checkQueue closes the channel on a 404.
      const channel = await connection.createChannel();
      channel.on('error', () => {});
      try {
        const info = await channel.checkQueue(queue);
        rows.push({
          queue,
          exists: true,
          messageCount: info.messageCount,
          consumerCount: info.consumerCount,
        });
      } catch {
        rows.push({
          queue,
          exists: false,
          messageCount: null,
          consumerCount: null,
        });
      } finally {
        await channel.close().catch(() => undefined);
      }
    }
    return rows;
  });
}

async function commandList(args) {
  const queue = requireQueue(args);
  return withConnection(args.brokerUrl, async (connection) => {
    const channel = await connection.createChannel();
    channel.on('error', () => {});
    try {
      const info = await assertDlqExists(channel, queue);
      const taken = await takeMessages(channel, queue, args.limit);
      const messages = taken.map((message, index) =>
        describeMessage(message, index),
      );
      requeueAll(channel, taken);
      return {
        queue,
        depth: info.messageCount,
        returned: messages.length,
        messages,
      };
    } finally {
      await channel.close().catch(() => undefined);
    }
  });
}

async function commandReplay(args) {
  const queue = requireQueue(args);
  requireConfirmation(args, `replay one message from "${queue}"`);
  if (!args.eventId) throw new UsageError('replay requires --event-id <uuid>');

  return withConnection(args.brokerUrl, async (connection) => {
    const channel = await connection.createChannel();
    const confirmChannel = await connection.createConfirmChannel();
    channel.on('error', () => {});
    confirmChannel.on('error', () => {});
    try {
      await assertDlqExists(channel, queue);
      const taken = await takeMessages(channel, queue, args.limit);
      const matchIndex = taken.findIndex((message) => {
        const envelope = tryParseEnvelope(message);
        return envelope !== null && envelope.eventId === args.eventId;
      });
      if (matchIndex === -1) {
        requeueAll(channel, taken);
        throw new NotFoundError(
          `No parseable message with eventId=${args.eventId} among the first ${taken.length} message(s) of "${queue}". Raise --limit, or inspect the DLQ with "list".`,
        );
      }

      const message = taken[matchIndex];
      const envelope = tryParseEnvelope(message);
      const routingKey = await publishReplay(
        confirmChannel,
        message,
        envelope,
        queue,
      );
      // Ack only after the republish was confirmed by the broker.
      channel.ack(message);
      const others = taken.filter((_item, index) => index !== matchIndex);
      requeueAll(channel, others);
      return {
        queue,
        replayed: 1,
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        routingKey,
        requeued: others.length,
      };
    } finally {
      await confirmChannel.close().catch(() => undefined);
      await channel.close().catch(() => undefined);
    }
  });
}

async function commandReplayAll(args) {
  const queue = requireQueue(args);
  requireConfirmation(
    args,
    `replay up to ${args.limit} message(s) from "${queue}"`,
  );

  return withConnection(args.brokerUrl, async (connection) => {
    const channel = await connection.createChannel();
    const confirmChannel = await connection.createConfirmChannel();
    channel.on('error', () => {});
    confirmChannel.on('error', () => {});
    try {
      await assertDlqExists(channel, queue);
      const taken = await takeMessages(channel, queue, args.limit);
      const acked = new Set();
      const replayed = [];
      const failed = [];

      for (const message of taken) {
        const envelope = tryParseEnvelope(message);
        if (envelope === null || !envelope.eventType) {
          // Unparseable poison: it can never be routed. Requeue it below so an
          // operator can inspect it; never ack-and-drop.
          failed.push({ reason: 'UNPARSEABLE', bytes: message.content.length });
          continue;
        }
        try {
          const routingKey = await publishReplay(
            confirmChannel,
            message,
            envelope,
            queue,
          );
          channel.ack(message);
          acked.add(message);
          replayed.push({
            eventId: envelope.eventId,
            eventType: envelope.eventType,
            routingKey,
          });
        } catch (error) {
          failed.push({
            eventId: envelope.eventId,
            eventType: envelope.eventType,
            reason: error && error.code ? String(error.code) : 'REPLAY_FAILED',
          });
        }
      }

      requeueAll(
        channel,
        taken.filter((message) => !acked.has(message)),
      );
      return {
        queue,
        replayed: replayed.length,
        failed: failed.length,
        requeued: taken.length - acked.size,
        details: { replayed, failed },
      };
    } finally {
      await confirmChannel.close().catch(() => undefined);
      await channel.close().catch(() => undefined);
    }
  });
}

async function commandMetrics(args) {
  const rows = await commandQueues(args);
  const measurable = rows.filter((row) => row.messageCount !== null);
  return {
    service: SERVICE,
    broker: maskBrokerUrl(args.brokerUrl),
    queues: rows,
    totalDepth:
      measurable.length > 0
        ? measurable.reduce((sum, row) => sum + row.messageCount, 0)
        : null,
    measuredAt: new Date().toISOString(),
  };
}

// ------------------------------------------------------------------- helpers

function requireQueue(args) {
  if (!args.queue) {
    throw new UsageError(
      `this command requires --queue <name>; the DLQs of ${SERVICE} are: ${serviceDlqQueues().join(', ')}`,
    );
  }
  return normalizeDlqName(args.queue);
}

function requireConfirmation(args, action) {
  if (process.env.NODE_ENV === 'production') {
    throw new RefusedError(
      'refusing to replay DLQ messages while NODE_ENV=production (CLAUDE.md).',
    );
  }
  if (!args.yes) {
    throw new RefusedError(
      `refusing to ${action} without --yes. Re-run with --yes to confirm; "list" shows the messages first and changes nothing.`,
    );
  }
}

function printHuman(command, result, args) {
  const broker = maskBrokerUrl(args.brokerUrl);
  if (command === 'queues' || command === 'metrics') {
    const rows = command === 'queues' ? result : result.queues;
    console.log(`[dlq] broker=${broker}`);
    for (const row of rows) {
      console.log(
        `  ${row.queue}: ${
          row.exists
            ? `depth=${row.messageCount} consumers=${row.consumerCount}`
            : 'MISSING'
        }`,
      );
    }
    if (command === 'metrics') {
      console.log(
        `  totalDepth=${result.totalDepth} measuredAt=${result.measuredAt}`,
      );
    }
    return;
  }
  if (command === 'list') {
    console.log(
      `[dlq] queue=${result.queue} depth=${result.depth} returned=${result.returned} (all messages requeued, nothing removed)`,
    );
    for (const message of result.messages) {
      console.log(
        `  #${message.index} eventId=${message.eventId ?? 'UNPARSEABLE'} eventType=${message.eventType ?? '-'} v${message.eventVersion ?? '-'} producer=${message.producer ?? '-'} reason=${message.deadLetterReason ?? '-'} retries=${message.retryCount} replays=${message.replayCount} bytes=${message.bytes}`,
      );
      if (message.payload !== null) {
        console.log(`      payload(masked)=${JSON.stringify(message.payload)}`);
      }
    }
    return;
  }
  if (command === 'replay') {
    console.log(
      `[dlq] replayed eventId=${result.eventId} eventType=${result.eventType} -> ${EXCHANGE_EVENTS}/${result.routingKey} from ${result.queue} (requeued ${result.requeued} untouched message(s))`,
    );
    console.log(
      '[dlq] eventId is unchanged and the retry counter was reset; consumers deduplicate on (message_id, consumer_name), so an already handled event is a no-op.',
    );
    return;
  }
  console.log(
    `[dlq] replay-all queue=${result.queue} replayed=${result.replayed} failed=${result.failed} requeued=${result.requeued}`,
  );
  for (const item of result.details.replayed) {
    console.log(
      `  -> ${item.eventType} eventId=${item.eventId} rk=${item.routingKey}`,
    );
  }
  for (const item of result.details.failed) {
    console.log(
      `  !! ${item.eventType ?? 'UNPARSEABLE'} eventId=${item.eventId ?? '-'} reason=${item.reason}`,
    );
  }
}

function resolveBrokerUrl(args) {
  return (
    args.brokerUrl ||
    process.env.RABBITMQ_URL ||
    'amqp://guest:guest@localhost:5672'
  );
}

const USAGE =
  'node tools/notification-dlq.cjs <queues|list|replay|replay-all|metrics> [--queue <name>] [--event-id <uuid>] [--limit N] [--broker-url <amqp url>] [--json] [--yes]';

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[dlq] ${error.message}`);
    console.error(`[dlq] usage: ${USAGE}`);
    process.exit(2);
    return;
  }
  // Load .env only for the broker URL, like the other tools in this repo.
  try {
    require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  } catch {
    // Without dotenv, --broker-url / RABBITMQ_URL still work.
  }
  args.brokerUrl = resolveBrokerUrl(args);

  const command = args._[0];
  const runners = {
    queues: commandQueues,
    list: commandList,
    replay: commandReplay,
    'replay-all': commandReplayAll,
    metrics: commandMetrics,
  };
  const runner = runners[command];
  if (!runner) {
    console.error(`[dlq] unknown command "${command ?? ''}"`);
    console.error(`[dlq] usage: ${USAGE}`);
    process.exit(2);
    return;
  }

  try {
    const result = await runner(args);
    if (args.json) console.log(JSON.stringify(result, null, 2));
    else printHuman(command, result, args);
    process.exit(0);
  } catch (error) {
    console.error(
      `[dlq] ${error && error.message ? error.message : String(error)}`,
    );
    if (error instanceof UsageError) process.exit(2);
    else if (error instanceof NotFoundError) process.exit(3);
    else if (error instanceof RefusedError) process.exit(4);
    else process.exit(1);
  }
}

module.exports = {
  SERVICE,
  EXCHANGE_EVENTS,
  DLQ_ROUTING_KEY,
  RETRY_COUNT_HEADER,
  DEAD_LETTER_REASON_HEADER,
  REPLAY_HEADER_COUNT,
  REPLAY_HEADER_AT,
  REPLAY_HEADER_FROM,
  REPLAY_HEADER_ORIGINAL_REASON,
  REPLAY_HEADER_BY,
  REPLAY_ACTOR,
  EVENT_DOMAINS,
  SENSITIVE_FIELD_PATTERNS,
  isSensitiveField,
  maskValue,
  maskBrokerUrl,
  normalizeDlqName,
  serviceDlqQueues,
  replayHeaders,
  routingKeyFor,
  describeMessage,
  parseArgs,
  UsageError,
  NotFoundError,
  RefusedError,
};

if (require.main === module) {
  main().catch((error) => {
    console.error(`[dlq] ${error && error.message ? error.message : error}`);
    process.exit(1);
  });
}
