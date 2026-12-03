INSERT INTO commerce.currencies (code, name, minor_unit_digits, is_active)
VALUES ('VND', 'Vietnamese Dong', 0, TRUE)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    minor_unit_digits = EXCLUDED.minor_unit_digits,
    is_active = EXCLUDED.is_active,
    updated_at = NOW();
