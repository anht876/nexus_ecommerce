import type { ChannelAdapter } from './channel-adapter.interface.js';

/** Multi-provider-style injection token (see consumer.module.ts: this NestJS
 * build ignores `multi: true`, so adapters are collected via a factory). */
export const CHANNEL_ADAPTERS = 'CHANNEL_ADAPTERS';

/**
 * Maps channel -> adapter. Built once at startup from the CHANNEL_ADAPTERS
 * provider; duplicate adapters for the same channel are a wiring bug and
 * fail fast.
 *
 * A channel WITHOUT an adapter is not an error here: the registry simply
 * reports it missing (has/get) and dispatch records a permanent
 * CHANNEL_ADAPTER_NOT_REGISTERED failure for notifications on that channel.
 * EMAIL is absent until NEB-75 ships the real adapter; adding it must not
 * require changes to routing, dispatch or this registry.
 */
export class ChannelAdapterRegistry {
  private readonly adapters: ReadonlyMap<string, ChannelAdapter>;

  constructor(adapters: readonly ChannelAdapter[] = []) {
    const map = new Map<string, ChannelAdapter>();
    for (const adapter of adapters) {
      if (map.has(adapter.channel)) {
        throw new Error(
          `Duplicate channel adapter for channel "${adapter.channel}".`,
        );
      }
      map.set(adapter.channel, adapter);
    }
    this.adapters = map;
  }

  get(channel: string): ChannelAdapter | undefined {
    return this.adapters.get(channel);
  }

  has(channel: string): boolean {
    return this.adapters.has(channel);
  }

  registeredChannels(): string[] {
    return [...this.adapters.keys()];
  }
}
