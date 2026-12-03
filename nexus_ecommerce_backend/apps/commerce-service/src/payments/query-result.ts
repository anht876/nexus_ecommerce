/**
 * Normalizes a raw TypeORM `query()` result to its row array.
 * PostgreSQL query runner returns `[rows, affectedCount]` for
 * `UPDATE ... RETURNING` and `DELETE ... RETURNING`, whereas `SELECT`
 * and `INSERT ... RETURNING` (and unit-test mocks) return `rows` directly.
 */
export function resultRows<T>(result: unknown): T[] {
  if (
    Array.isArray(result) &&
    result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
  ) {
    return result[0] as T[];
  }
  return Array.isArray(result) ? (result as T[]) : [];
}
