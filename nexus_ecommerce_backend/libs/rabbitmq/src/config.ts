const DEFAULT_URL = 'amqp://guest:guest@localhost:5672';
const DEFAULT_PREFETCH = 10;
const DEFAULT_RETRY_DELAYS = [1000, 5000, 30000];

export interface RabbitMQConfig {
  url: string;
  prefetch: number;
  retryDelaysMs: number[];
  maxRetries: number;
}

/**
 * Reads RabbitMQ settings from environment variables with sensible defaults.
 */
export function loadRabbitMQConfig(
  env: NodeJS.ProcessEnv = process.env,
): RabbitMQConfig {
  const parsedDelays = (env.RABBITMQ_RETRY_DELAYS_MS || '')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value) && value > 0);

  const retryDelaysMs =
    parsedDelays.length > 0 ? parsedDelays : DEFAULT_RETRY_DELAYS;
  const prefetch =
    Number(env.RABBITMQ_PREFETCH || DEFAULT_PREFETCH) || DEFAULT_PREFETCH;
  const maxRetries =
    Number(env.RABBITMQ_MAX_RETRIES || retryDelaysMs.length) ||
    retryDelaysMs.length;

  return {
    url: env.RABBITMQ_URL || DEFAULT_URL,
    prefetch,
    retryDelaysMs,
    maxRetries,
  };
}
