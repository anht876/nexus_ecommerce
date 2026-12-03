import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ connect: vi.fn() }));

vi.mock('amqplib', () => ({ default: { connect: mocks.connect } }));

import { RabbitMQConnection } from '../src/rabbitmq.connection.js';

describe('RabbitMQConnection (unit)', () => {
  it('should lazily connect and create channels, then close', async () => {
    const channel = {
      close: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(),
    };
    const confirmChannel = {
      close: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(),
    };
    const connectionModel = {
      createChannel: vi.fn().mockResolvedValue(channel),
      createConfirmChannel: vi.fn().mockResolvedValue(confirmChannel),
      close: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(),
    };
    mocks.connect.mockResolvedValue(connectionModel);

    const connection = new RabbitMQConnection('amqp://localhost');
    const created = await connection.createChannel();
    expect(created).toBe(channel);
    expect(mocks.connect).toHaveBeenCalledWith('amqp://localhost');

    const confirm = await connection.createConfirmChannel();
    expect(confirm).toBe(confirmChannel);

    await connection.close();
    expect(connectionModel.close).toHaveBeenCalled();
  });
});
