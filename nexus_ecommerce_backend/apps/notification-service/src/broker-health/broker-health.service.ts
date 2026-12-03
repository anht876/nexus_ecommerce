import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  defaultEventRegistry,
  type EventEnvelope,
  type MessageBrokerRecoveredPayloadV1,
  type MessageBrokerUnavailablePayloadV1,
} from '@nexus/event-bus';
import {
  BrokerHealthMonitor,
  RabbitMQConnection,
  dlqQueue,
  getQueueDepths,
  toBrokerFailureReason,
  type BrokerHealthState,
  type BrokerHealthTransition,
  type BrokerProbeResult,
  type DefaultBrokerAvailabilityGate,
} from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import { NotificationConsumerService } from '../consumer/notification-consumer.service.js';
import { EventLogConsumerService } from '../event-log/event-log-consumer.service.js';
import { NotificationEventPublisher } from '../outbox/notification-event-publisher.js';
import {
  loadBrokerHealthConfig,
  type BrokerHealthConfig,
} from './broker-health.constants.js';
import { BrokerHealthStateRepository } from './broker-health-state.repository.js';
import { BrokerMetricsService } from './broker-metrics.service.js';
import { BROKER_AVAILABILITY_GATE } from './broker-runtime.module.js';

export interface BrokerHealthStatus {
  readonly brokerId: string;
  readonly serviceId: string;
  readonly monitoring: {
    readonly enabled: boolean;
    readonly checkIntervalMs: number;
    readonly failureThreshold: number;
    readonly recoveryThreshold: number;
    readonly probeTimeoutMs: number;
    readonly reconnectBaseDelayMs: number;
    readonly reconnectMaxDelayMs: number;
  };
  /** State as measured in this process. */
  readonly state: BrokerHealthState;
  /** What broker-dependent work is currently allowed to run. */
  readonly gateAvailable: boolean;
  /** Durable state, the authority across restarts. */
  readonly persisted: {
    readonly state: BrokerHealthState | null;
    readonly outageId: string | null;
    readonly detectedAt: string | null;
    readonly consecutiveFailures: number | null;
    readonly lastReason: string | null;
    readonly lastCheckAt: string | null;
  };
  readonly metrics: ReturnType<BrokerMetricsService['snapshot']>;
}

interface OutageIdentity {
  readonly startedAt: number;
  readonly outageId: string;
  readonly unavailableEventId: string;
  readonly recoveredEventId: string;
}

/**
 * Broker health check and recovery orchestration (NEB-77).
 *
 * SRS: check periodically, retry, record an error event once the failure is
 * confirmed, record a restoration event on recovery, log every activity, and
 * pause broker-dependent operations while the rest of the service keeps running.
 *
 * How each requirement is met:
 * - Periodic check + retry: `BrokerHealthMonitor` (shared lib) probes with its
 *   own channel every `BROKER_HEALTH_CHECK_INTERVAL_MS`; after a failure it
 *   retries on an exponential backoff with jitter (1s -> 30s) and only declares
 *   the broker UNAVAILABLE after `failureThreshold` consecutive failures.
 * - Durable events: both transitions are written to `notification_outbox` in the
 *   SAME transaction as `broker_health_state`. Nothing is buffered in memory, so
 *   a restart during an outage neither loses the event nor records a second
 *   MessageBrokerUnavailable for the same outage (the outage identity and both
 *   envelope eventIds are generated once and persisted).
 * - Publishing order: the relay drains oldest-first, and the Unavailable row is
 *   created when the outage starts while the Recovered row is created only after
 *   the topology was re-declared and both consumers resubscribed, so
 *   MessageBrokerUnavailable always leaves first.
 * - Pause/resume: the gate closes on UNAVAILABLE (outbox relay stops; consumers
 *   are down with the broker anyway) and reopens on recovery. Email/push
 *   dispatch and its retry scheduler never consult the gate: they do not need
 *   RabbitMQ and must keep running (SRS: the rest keeps working).
 * - Logging: every probe, transition, restore step and persistence failure is
 *   logged with short reason codes only — never a raw driver message, which can
 *   carry host, vhost or credentials.
 */
@Injectable()
export class BrokerHealthService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(BrokerHealthService.name);
  private readonly cfg: BrokerHealthConfig;
  private monitor?: BrokerHealthMonitor;
  private unsubscribeProbe?: () => void;
  private unsubscribeTransition?: () => void;
  private outageIdentity?: OutageIdentity;
  private pendingOutage: BrokerHealthTransition | null = null;
  private pendingRecovery: BrokerHealthTransition | null = null;
  private pendingRecoveryRestored = false;
  /** Serializes the async work triggered by sync monitor callbacks. */
  private taskChain: Promise<void> = Promise.resolve();

  constructor(
    config: ConfigService,
    private readonly db: DataSource,
    private readonly states: BrokerHealthStateRepository,
    private readonly events: NotificationEventPublisher,
    private readonly metrics: BrokerMetricsService,
    private readonly connection: RabbitMQConnection,
    private readonly notificationConsumer: NotificationConsumerService,
    private readonly eventLogConsumer: EventLogConsumerService,
    @Inject(BROKER_AVAILABILITY_GATE)
    private readonly gate: DefaultBrokerAvailabilityGate,
  ) {
    this.cfg = loadBrokerHealthConfig(config);
  }

  get monitorInstance(): BrokerHealthMonitor | undefined {
    return this.monitor;
  }

  async onApplicationBootstrap(): Promise<void> {
    const persisted = await this.readPersistedState();
    const monitor = new BrokerHealthMonitor({
      probe: () => this.probe(),
      checkIntervalMs: this.cfg.checkIntervalMs,
      failureThreshold: this.cfg.failureThreshold,
      recoveryThreshold: this.cfg.recoveryThreshold,
      probeTimeoutMs: this.cfg.probeTimeoutMs,
      backoffBaseDelayMs: this.cfg.reconnectBaseDelayMs,
      backoffMaxDelayMs: this.cfg.reconnectMaxDelayMs,
    });
    this.monitor = monitor;

    if (persisted?.state === 'UNAVAILABLE') {
      // Restart during an outage: keep the SAME outage so no duplicate
      // MessageBrokerUnavailable is recorded, and so the recovery still reports
      // the outage length measured from the persisted detection time.
      monitor.seedState('UNAVAILABLE', persisted.detectedAt?.getTime() ?? null);
      this.gate.setAvailable(false);
      this.logger.warn(
        `Restored persisted broker outage broker=${persisted.brokerId} outageId=${persisted.outageId} detectedAt=${persisted.detectedAt?.toISOString() ?? 'unknown'}; broker-dependent work stays paused until recovery is confirmed.`,
      );
    }

    this.unsubscribeProbe = monitor.onProbe((result) => {
      this.serialize(() => this.handleProbe(result));
    });
    this.unsubscribeTransition = monitor.onTransition((transition) => {
      this.serialize(() => this.handleTransition(transition));
    });
    this.metrics.setBrokerHealth(monitor.getMetrics());

    if (!this.cfg.enabled) {
      this.logger.warn(
        'Broker health monitoring disabled (BROKER_HEALTH_ENABLED=false); no periodic check, no broker-health events.',
      );
      return;
    }
    monitor.start();
    this.logger.log(
      `Broker health monitoring started broker=${this.cfg.brokerId} interval=${this.cfg.checkIntervalMs}ms failureThreshold=${this.cfg.failureThreshold} recoveryThreshold=${this.cfg.recoveryThreshold} probeTimeout=${this.cfg.probeTimeoutMs}ms backoff=${this.cfg.reconnectBaseDelayMs}-${this.cfg.reconnectMaxDelayMs}ms`,
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.monitor?.stop();
    this.unsubscribeProbe?.();
    this.unsubscribeTransition?.();
    // Let queued persistence work finish before the DataSource goes away.
    await this.drainTasks();
    await this.connection.close().catch(() => undefined);
    this.logger.log('Broker health monitoring stopped.');
  }

  /**
   * Runs one check immediately and awaits the work it triggered, so the caller
   * observes a settled state (durable record written, gate updated).
   */
  async checkNow(): Promise<BrokerHealthState> {
    if (!this.monitor) return 'AVAILABLE';
    const state = await this.monitor.checkOnce();
    await this.drainTasks();
    return state;
  }

  /**
   * Awaits the persistence work queued by the monitor's synchronous callbacks.
   * The chain already swallows and logs its own errors, so this never rejects.
   */
  async drainTasks(): Promise<void> {
    await this.taskChain;
  }

  async getStatus(): Promise<BrokerHealthStatus> {
    const persisted = await this.readPersistedState();
    return {
      brokerId: this.cfg.brokerId,
      serviceId: this.cfg.serviceId,
      monitoring: {
        enabled: this.cfg.enabled,
        checkIntervalMs: this.cfg.checkIntervalMs,
        failureThreshold: this.cfg.failureThreshold,
        recoveryThreshold: this.cfg.recoveryThreshold,
        probeTimeoutMs: this.cfg.probeTimeoutMs,
        reconnectBaseDelayMs: this.cfg.reconnectBaseDelayMs,
        reconnectMaxDelayMs: this.cfg.reconnectMaxDelayMs,
      },
      state: this.monitor?.getState() ?? 'AVAILABLE',
      gateAvailable: this.gate.isAvailable(),
      persisted: {
        state: persisted?.state ?? null,
        outageId: persisted?.outageId ?? null,
        detectedAt: persisted?.detectedAt?.toISOString() ?? null,
        consecutiveFailures: persisted?.consecutiveFailures ?? null,
        lastReason: persisted?.lastReason ?? null,
        lastCheckAt: persisted?.lastCheckAt?.toISOString() ?? null,
      },
      metrics: this.metrics.snapshot(),
    };
  }

  // ---------------------------------------------------------------- internals

  private serialize(task: () => Promise<void>): void {
    this.taskChain = this.taskChain.then(task).catch((error: unknown) => {
      this.logger.error(
        `Broker health task failed reason=${toBrokerFailureReason(error, 'HEALTH_TASK_FAILED')}`,
      );
    });
  }

  private async readPersistedState() {
    try {
      return await this.states.read(this.cfg.brokerId);
    } catch (error) {
      // Database unavailable: monitoring still runs, the durable record is
      // simply not readable right now.
      this.logger.error(
        `Cannot read broker_health_state reason=${toBrokerFailureReason(error, 'DB_READ_FAILED')}`,
      );
      return null;
    }
  }

  /**
   * One connectivity probe. Opening a channel proves the TCP connection, the
   * AMQP handshake and the vhost all work; it deliberately does NOT assert the
   * topology, so a broker that is up but not yet provisioned is not reported as
   * an outage (recovery re-declares the topology anyway).
   */
  private async probe(): Promise<void> {
    const channel = await this.connection.createChannel();
    await channel.close().catch(() => undefined);
  }

  private async handleProbe(result: BrokerProbeResult): Promise<void> {
    if (this.monitor) this.metrics.setBrokerHealth(this.monitor.getMetrics());

    if (result.ok) {
      this.logger.debug(
        `Broker health check OK broker=${this.cfg.brokerId} state=${result.state} consecutiveSuccesses=${result.consecutiveSuccesses}`,
      );
      await this.refreshDlqDepths();
      // The monitor emits a recovery transition immediately before this probe
      // callback. Restoring here avoids a duplicate attempt for the same check
      // and lets later successful probes retry a failed resubscription.
      if (this.pendingRecovery) await this.finishRecovery();
      if (this.pendingOutage) await this.persistOutage(this.pendingOutage);
    } else {
      this.logger.warn(
        `Broker health check FAILED broker=${this.cfg.brokerId} reason=${result.reason} consecutiveFailures=${result.consecutiveFailures} state=${result.state}`,
      );
      if (this.pendingOutage) await this.persistOutage(this.pendingOutage);
    }
    await this.recordCheck(result);
  }

  private async recordCheck(result: BrokerProbeResult): Promise<void> {
    try {
      await this.states.recordCheck({
        brokerId: this.cfg.brokerId,
        serviceId: this.cfg.serviceId,
        ok: result.ok,
        reason: result.reason,
        consecutiveFailures: result.consecutiveFailures,
      });
    } catch (error) {
      this.logger.error(
        `Cannot persist broker health check reason=${toBrokerFailureReason(error, 'DB_WRITE_FAILED')}`,
      );
    }
  }

  private async handleTransition(
    transition: BrokerHealthTransition,
  ): Promise<void> {
    if (this.monitor) this.metrics.setBrokerHealth(this.monitor.getMetrics());

    if (transition.to === 'UNAVAILABLE') {
      this.logger.error(
        `Message broker UNAVAILABLE broker=${this.cfg.brokerId} service=${this.cfg.serviceId} reason=${transition.reason} consecutiveFailures=${transition.consecutiveFailures}; pausing broker-dependent work (email/push dispatch and its retry scheduler keep running).`,
      );
      this.metrics.recordOutageStarted();
      // Pause first: stop hammering a broker that is down.
      this.gate.setAvailable(false);
      this.pendingOutage = transition;
      await this.persistOutage(transition);
      return;
    }

    const outageMs = transition.outageMs;
    this.logger.log(
      `Message broker RECOVERED broker=${this.cfg.brokerId} service=${this.cfg.serviceId} outageMs=${outageMs} probesDuringOutage=${transition.probesDuringOutage}; re-declaring topology and resubscribing consumers.`,
    );
    this.pendingRecovery = transition;
    this.pendingRecoveryRestored = false;
    // handleProbe follows synchronously for this same health check and performs
    // the initial restore attempt exactly once.
  }

  /**
   * Finish a confirmed recovery only after every enabled consumer has restored
   * its topology and subscription. If one restore fails, keep the gate closed;
   * the next successful health probe retries the restore instead of falsely
   * reporting AVAILABLE and permanently leaving a queue unconsumed.
   */
  private async finishRecovery(): Promise<void> {
    const transition = this.pendingRecovery;
    if (!transition) return;

    if (!this.pendingRecoveryRestored) {
      const restored = await this.restoreBrokerSide();
      if (!restored) return;
      this.pendingRecoveryRestored = true;
      this.metrics.recordRecovery(transition.outageMs);
      // Open only after the broker side is usable, so the relay cannot publish
      // ahead of consumers that failed their first resubscribe attempt.
      this.gate.setAvailable(true);
    }

    await this.persistRecovery(transition);
    if (!this.pendingRecovery) {
      this.pendingRecoveryRestored = false;
    }
  }

  /** Requirement 5: re-declare the topology and resubscribe every enabled consumer. */
  private async restoreBrokerSide(): Promise<boolean> {
    const restored: string[] = [];
    const notificationEnabled = this.notificationConsumer.isEnabled();
    const notificationRestored = await this.notificationConsumer.resubscribe();
    if (notificationRestored) {
      restored.push(this.notificationConsumer.queue);
    }
    const eventLogRestored = await this.eventLogConsumer.resubscribe();
    if (eventLogRestored) {
      restored.push(this.eventLogConsumer.queue);
    }
    for (const queue of restored) {
      // Each resubscribe re-declares its own queue, bindings and retry/DLQ
      // resources before consuming.
      this.metrics.recordTopologyRedeclare();
      this.metrics.recordConsumerResubscribe();
      this.logger.log(
        `Topology re-declared and consumer resubscribed queue=${queue}`,
      );
    }
    const allRequiredConsumersRestored =
      (!notificationEnabled || notificationRestored) && eventLogRestored;
    if (!allRequiredConsumersRestored) {
      this.logger.warn(
        `Consumer restore incomplete after broker recovery; keeping broker-dependent work paused and retrying on the next successful health check. notificationEnabled=${notificationEnabled} notificationRestored=${notificationRestored} eventLogRestored=${eventLogRestored}`,
      );
    }
    await this.refreshDlqDepths();
    return allRequiredConsumersRestored;
  }

  private async persistOutage(
    transition: BrokerHealthTransition,
  ): Promise<boolean> {
    const identity = this.outageIdentityFor(transition);
    try {
      const outcome = await this.db.transaction(async (manager) => {
        const { state } = await this.states.openOutage(
          {
            brokerId: this.cfg.brokerId,
            serviceId: this.cfg.serviceId,
            outageId: identity.outageId,
            unavailableEventId: identity.unavailableEventId,
            recoveredEventId: identity.recoveredEventId,
            detectedAt: new Date(transition.outageStartedAt),
            reason: transition.reason,
            consecutiveFailures: Math.max(1, transition.consecutiveFailures),
          },
          manager,
        );
        // The persisted row is authoritative: after a restart it carries the ids
        // of the outage that was already recorded, which is exactly what makes
        // the enqueue below collide instead of duplicating the event.
        const eventId = state.unavailableEventId;
        if (!eventId) {
          throw new Error('broker_health_state has no unavailable_event_id');
        }
        const envelope = this.buildUnavailableEnvelope(
          eventId,
          state,
          transition,
        );
        const { enqueued } = await this.events.publish(envelope, manager);
        return { enqueued, outageId: state.outageId };
      });
      this.pendingOutage = null;
      this.logger.log(
        `MessageBrokerUnavailable recorded durably eventId=${identity.unavailableEventId} outageId=${outcome.outageId} enqueued=${outcome.enqueued} (published by the outbox relay once the broker accepts publishes again)`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to record MessageBrokerUnavailable (will retry on the next check) reason=${toBrokerFailureReason(error, 'DB_WRITE_FAILED')}`,
      );
      return false;
    }
  }

  private async persistRecovery(
    transition: BrokerHealthTransition,
  ): Promise<boolean> {
    try {
      const outcome = await this.db.transaction(async (manager) => {
        const { closed, state } = await this.states.closeOutage(
          this.cfg.brokerId,
          this.cfg.serviceId,
          manager,
        );
        if (!closed || !state?.recoveredEventId) {
          return { closed, enqueued: false };
        }
        const envelope = this.buildRecoveredEnvelope(
          state.recoveredEventId,
          state,
          transition,
        );
        const { enqueued } = await this.events.publish(envelope, manager);
        return { closed: true, enqueued };
      });
      if (outcome.closed) {
        this.pendingRecovery = null;
        this.outageIdentity = undefined;
        this.logger.log(
          `MessageBrokerRecovered recorded durably enqueued=${outcome.enqueued}; the outbox relay publishes it after MessageBrokerUnavailable.`,
        );
      }
      return outcome.closed;
    } catch (error) {
      this.logger.error(
        `Failed to record MessageBrokerRecovered (will retry on the next check) reason=${toBrokerFailureReason(error, 'DB_WRITE_FAILED')}`,
      );
      return false;
    }
  }

  /**
   * Identity of the outage currently being recorded. Generated once per
   * `outageStartedAt` and reused by every retry of the same transition, so a
   * failed persist never creates a second pair of events for one outage.
   */
  private outageIdentityFor(
    transition: BrokerHealthTransition,
  ): OutageIdentity {
    const cached = this.outageIdentity;
    if (cached && cached.startedAt === transition.outageStartedAt)
      return cached;
    const identity: OutageIdentity = {
      startedAt: transition.outageStartedAt,
      outageId: randomUUID(),
      unavailableEventId: randomUUID(),
      recoveredEventId: randomUUID(),
    };
    this.outageIdentity = identity;
    return identity;
  }

  private buildUnavailableEnvelope(
    eventId: string,
    state: { outageId: string | null; detectedAt: Date | null },
    transition: BrokerHealthTransition,
  ): EventEnvelope<MessageBrokerUnavailablePayloadV1> {
    const detectedAt = (
      state.detectedAt ?? new Date(transition.outageStartedAt)
    ).toISOString();
    const payload: MessageBrokerUnavailablePayloadV1 = {
      brokerId: this.cfg.brokerId,
      serviceId: this.cfg.serviceId,
      detectedAt,
      // Short code only: never a raw exception message (masking policy).
      reason: transition.reason,
      consecutiveFailures: Math.max(1, transition.consecutiveFailures),
    };
    return defaultEventRegistry.createEvent({
      eventType: 'MessageBrokerUnavailable',
      eventVersion: 1,
      producer: this.cfg.serviceId,
      eventId,
      timestamp: detectedAt,
      traceId: state.outageId ?? eventId,
      payload,
    });
  }

  private buildRecoveredEnvelope(
    eventId: string,
    state: { detectedAt: Date | null },
    transition: BrokerHealthTransition,
  ): EventEnvelope<MessageBrokerRecoveredPayloadV1> {
    const recoveredAt = new Date(transition.at).toISOString();
    // Prefer the durable detection time so the outage length survives a restart.
    const outageMs = state.detectedAt
      ? Math.max(0, transition.at - state.detectedAt.getTime())
      : Math.max(0, transition.outageMs);
    const payload: MessageBrokerRecoveredPayloadV1 = {
      brokerId: this.cfg.brokerId,
      serviceId: this.cfg.serviceId,
      recoveredAt,
      outageMs,
      reconnectAttempts: Math.max(0, transition.probesDuringOutage),
    };
    return defaultEventRegistry.createEvent({
      eventType: 'MessageBrokerRecovered',
      eventVersion: 1,
      producer: this.cfg.serviceId,
      eventId,
      timestamp: recoveredAt,
      traceId: eventId,
      payload,
    });
  }

  /** DLQ depth metric (requirement 6), measured on this service's own DLQs. */
  private async refreshDlqDepths(): Promise<void> {
    try {
      const depths = await getQueueDepths(this.connection, [
        dlqQueue(this.notificationConsumer.queue),
        dlqQueue(this.eventLogConsumer.queue),
      ]);
      this.metrics.setDlqDepths(depths);
    } catch (error) {
      this.logger.debug(
        `DLQ depth refresh failed reason=${toBrokerFailureReason(error, 'DLQ_DEPTH_FAILED')}`,
      );
    }
  }
}
