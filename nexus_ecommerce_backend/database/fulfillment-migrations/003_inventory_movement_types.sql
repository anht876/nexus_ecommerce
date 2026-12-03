-- Migration: 003_inventory_movement_types
-- Preserve specific manual inventory movement types on databases created before
-- DAMAGE, REPAIR, and WRITE_OFF were added to the original schema constraint.

ALTER TABLE fulfillment.inventory_movements
  DROP CONSTRAINT IF EXISTS inventory_movements_movement_type_check;

ALTER TABLE fulfillment.inventory_movements
  ADD CONSTRAINT inventory_movements_movement_type_check
  CHECK (movement_type IN (
    'INTAKE', 'RESERVE', 'RELEASE', 'COMMIT', 'PICK', 'SHIP', 'ADJUSTMENT',
    'RETURN', 'DAMAGE', 'REPAIR', 'WRITE_OFF'
  ));
