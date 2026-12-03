import { describe, expect, it } from 'vitest';
import type {
  ChannelAdapter,
  ChannelSendRequest,
  ChannelSendResult,
} from './channel-adapter.interface.js';
import { ChannelAdapterRegistry } from './channel-registry.js';

function adapter(channel: 'PUSH' | 'EMAIL'): ChannelAdapter {
  return {
    channel,
    send: async (_request: ChannelSendRequest): Promise<ChannelSendResult> => ({
      deviceResults: [],
    }),
  };
}

describe('ChannelAdapterRegistry', () => {
  it('looks up adapters by channel', () => {
    const push = adapter('PUSH');
    const registry = new ChannelAdapterRegistry([push]);
    expect(registry.get('PUSH')).toBe(push);
    expect(registry.has('PUSH')).toBe(true);
    expect(registry.has('EMAIL')).toBe(false);
    expect(registry.get('EMAIL')).toBeUndefined();
  });

  it('lists the registered channels', () => {
    const registry = new ChannelAdapterRegistry([adapter('PUSH')]);
    expect(registry.registeredChannels()).toEqual(['PUSH']);
  });

  it('defaults to empty when no adapters are provided', () => {
    const registry = new ChannelAdapterRegistry();
    expect(registry.registeredChannels()).toEqual([]);
    expect(registry.has('PUSH')).toBe(false);
  });

  it('fails fast on duplicate adapters for the same channel (wiring bug)', () => {
    expect(
      () => new ChannelAdapterRegistry([adapter('PUSH'), adapter('PUSH')]),
    ).toThrow(/Duplicate channel adapter for channel "PUSH"/);
  });
});
