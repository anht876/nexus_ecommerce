/**
 * NEX-FUL-02 — shared types for inventory adjustments and ledger queries.
 *
 * All numeric quantities are returned as strings to preserve BIGINT precision
 * from PostgreSQL (the DB stores them as BIGINT).
 */

export interface InventoryBalanceRow {
  id: string;
  sku_id: string;
  warehouse_id: string;
  total_qty: string;
  available_qty: string;
  reserved_qty: string;
  unavailable_qty: string;
  version: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface MovementRow {
  id: string;
  sku_id: string;
  warehouse_id: string;
  movement_type:
    | 'INTAKE'
    | 'RESERVE'
    | 'RELEASE'
    | 'COMMIT'
    | 'PICK'
    | 'SHIP'
    | 'ADJUSTMENT'
    | 'RETURN'
    | 'DAMAGE'
    | 'REPAIR'
    | 'WRITE_OFF';
  quantity: string;
  before_qty: Record<string, string | number>;
  after_qty: Record<string, string | number>;
  reference_type: string | null;
  reference_id: string | null;
  reservation_group_id: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: Date | string;
}

export const ADJUSTMENT_OPERATIONS = [
  'INTAKE',
  'RETURN',
  'DAMAGE',
  'REPAIR',
  'WRITE_OFF',
] as const;
export type AdjustmentOperation = (typeof ADJUSTMENT_OPERATIONS)[number];

export interface ComputedDeltas {
  movementType: 'INTAKE' | 'RETURN' | 'DAMAGE' | 'REPAIR' | 'WRITE_OFF';
  deltaTotal: number;
  deltaAvailable: number;
  deltaReserved: number;
  deltaUnavailable: number;
}
