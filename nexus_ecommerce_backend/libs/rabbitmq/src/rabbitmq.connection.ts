import amqplib from 'amqplib';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface RabbitMQConnectionOptions {
  /** Injectable connector (tests). Defaults to amqplib.connect. */
  readonly connectFn?: (url: string) => Promise<amqplib.ChannelModel>;
}

/**
 * Lazy RabbitMQ connection manager. Channels are created on demand and dropped
 * together when the connection goes away.
 *
 * Reconnection model (NEB-77): this class does NOT run its own retry loop. A
 * dropped connection is reported through `onDisconnect` so cached channels are
 * discarded, and the next `connect()` (triggered by the broker-health monitor's
 * recovery sequence) opens a fresh one. Keeping a single retry driver — the
 * `BrokerHealthMonitor`, which probes with exponential backoff and jitter —
 * avoids two loops racing to reconnect and makes the recovery order explicit:
 * probe ok -> declareTopology -> consumer resubscribe -> publish events.
 *
 * No message is lost by a disconnect: messages an old channel had not acked are
 * requeued by the broker when that channel dies.
 */
export class RabbitMQConnection {
  private connection?: amqplib.ChannelModel;
  private readonly channels = new Set<amqplib.Channel>();
  private readonly disconnectListeners = new Set<() => void>();
  private pendingConnect?: Promise<amqplib.ChannelModel>;
  private closedIntentionally = false;
  private state: ConnectionState = 'disconnected';
  private readonly connectFn: (url: string) => Promise<amqplib.ChannelModel>;

  constructor(
    private readonly url: string,
    options: RabbitMQConnectionOptions = {},
  ) {
    this.connectFn = options.connectFn ?? ((u) => amqplib.connect(u));
  }

  getState(): ConnectionState {
    return this.state;
  }

  /** True once `close()` was called on purpose (no further reconnect). */
  isClosed(): boolean {
    return this.closedIntentionally;
  }

  async connect(): Promise<amqplib.ChannelModel> {
    if (this.connection) return this.connection;
    // Collapse concurrent callers onto a single in-flight connect.
    if (!this.pendingConnect) {
      this.pendingConnect = this.openConnection().finally(() => {
        this.pendingConnect = undefined;
      });
    }
    return this.pendingConnect;
  }

  private async openConnection(): Promise<amqplib.ChannelModel> {
    this.state = 'connecting';
    try {
      const connection = await this.connectFn(this.url);
      // Swallow the 'error' that accompanies a server-initiated close; the
      // state transition is driven by the 'close' event below.
      connection.on('error', () => {});
      connection.on('close', () => {
        this.handleClose();
      });
      this.connection = connection;
      this.state = 'connected';
      return connection;
    } catch (error) {
      this.state = this.connection ? 'connected' : 'disconnected';
      throw error;
    }
  }

  async createChannel(): Promise<amqplib.Channel> {
    const connection = await this.connect();
    const channel = await connection.createChannel();
    // Swallow the benign 'error' emitted on server-initiated close (Goodbye);
    // real failures still surface via the operation's promise rejection.
    channel.on('error', () => {});
    this.channels.add(channel);
    return channel;
  }

  async createConfirmChannel(): Promise<amqplib.ConfirmChannel> {
    const connection = await this.connect();
    const channel = await connection.createConfirmChannel();
    channel.on('error', () => {});
    this.channels.add(channel);
    return channel;
  }

  /**
   * Notified after an UNEXPECTED close. Subscribers drop anything cached on the
   * dead connection (publisher confirm channel, consume channel).
   */
  onDisconnect(listener: () => void): () => void {
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }

  private handleClose(): void {
    const wasConnected = this.connection !== undefined;
    this.connection = undefined;
    this.channels.clear();
    this.state = 'disconnected';
    if (this.closedIntentionally || !wasConnected) return;
    for (const listener of this.disconnectListeners) {
      try {
        listener();
      } catch {
        // A listener failure must not break the other subscribers.
      }
    }
  }

  async close(): Promise<void> {
    this.closedIntentionally = true;
    for (const channel of this.channels) {
      await channel.close().catch(() => undefined);
    }
    this.channels.clear();
    const connection = this.connection;
    this.connection = undefined;
    this.state = 'disconnected';
    if (connection) {
      await connection.close().catch(() => undefined);
    }
  }
}
