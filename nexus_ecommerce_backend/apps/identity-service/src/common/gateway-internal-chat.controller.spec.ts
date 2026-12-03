import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  GatewayChatCallerGuard,
  GatewayInternalChatController,
} from './gateway-internal-chat.controller.js';

const targetUserId = 'bbc8b4e7-bbc6-4ec0-a455-23f18451ebaa';

function context(caller: unknown) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers: { 'x-authenticated-service': caller } }),
    }),
  } as unknown as ExecutionContext;
}

describe('Identity internal Chat profile boundary', () => {
  const guard = new GatewayChatCallerGuard();
  it.each([undefined, '', 'identity', 'catalog', ['chat'], 'Chat'])(
    'blocks non-Chat caller %s',
    (caller) => {
      expect(() => guard.canActivate(context(caller))).toThrow();
    },
  );
  it('accepts only the authenticated chat service identity', () => {
    expect(guard.canActivate(context('chat'))).toBe(true);
  });

  it('selects only non-sensitive fields for the internal projection', async () => {
    const query = vi.fn().mockResolvedValue([
      {
        id: targetUserId,
        fullName: 'Buyer',
        status: 'ACTIVE',
        deletedAt: null,
        roles: ['BUYER'],
        email: 'must-not-escape@example.test',
        passwordHash: 'must-not-escape',
      },
    ]);
    const controller = new GatewayInternalChatController({
      query,
    } as unknown as DataSource);
    const result = await controller.getChatProfile(targetUserId);
    expect(result).toEqual({
      id: targetUserId,
      fullName: 'Buyer',
      status: 'ACTIVE',
      roles: ['BUYER'],
    });
    expect(JSON.stringify(result)).not.toContain('must-not-escape');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE u.id = $1'),
      [targetUserId],
    );
  });

  it('masks deleted and nonexistent user details', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: targetUserId,
          fullName: 'Deleted',
          status: 'ACTIVE',
          deletedAt: new Date(),
          roles: ['BUYER'],
        },
      ])
      .mockResolvedValueOnce([]);
    const controller = new GatewayInternalChatController({
      query,
    } as unknown as DataSource);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(await controller.getChatProfile(targetUserId)).toEqual({
        id: targetUserId,
        fullName: '',
        status: 'DELETED',
        roles: [],
      });
    }
  });
});
