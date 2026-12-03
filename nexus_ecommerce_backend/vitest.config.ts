import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // NestJS relies on TypeScript's legacy decorators and runtime type metadata.
  // Vitest 4 / Vite 8 use Oxc; set these explicitly so test files and shared
  // libraries (including @nexus/rabbitmq) are transformed consistently.
  oxc: {
    decorator: {
      legacy: true,
      emitDecoratorMetadata: true,
    },
    assumptions: {
      setPublicClassFields: true,
    },
    typescript: {
      removeClassFieldsWithoutInitializer: true,
    },
  },
  resolve: {
    // Explicit alias for the shared event contract library. tsconfigPaths alone
    // cannot resolve it from spec files outside every project tsconfig.
    alias: {
      '@nexus/event-bus': fileURLToPath(
        new URL('./libs/event-bus/src/index.ts', import.meta.url),
      ),
      '@nexus/rabbitmq': fileURLToPath(
        new URL('./libs/rabbitmq/src/index.ts', import.meta.url),
      ),
    },
    // Resolves the path aliases declared in tsconfig.json, including the ones
    // added by `nest g library`. Requires Vite 8, which ships this option.
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
  },
});
