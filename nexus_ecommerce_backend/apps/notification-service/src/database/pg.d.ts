/**
 * Minimal ambient types for the `pg` driver: the package ships an ESM entry
 * without declarations and the repo does not depend on @types/pg. Only the
 * Pool surface used by the migration runner and integration tests is typed.
 */
declare module 'pg' {
  export interface PgQueryResult {
    rows: unknown[];
    rowCount: number | null;
  }

  export interface PgPoolConfig {
    connectionString?: string;
    connectionTimeoutMillis?: number;
    max?: number;
  }

  export class Pool {
    constructor(config: PgPoolConfig);
    query(text: string, values?: unknown[]): Promise<PgQueryResult>;
    end(): Promise<void>;
  }

  const pg: { Pool: typeof Pool };
  export default pg;
}
