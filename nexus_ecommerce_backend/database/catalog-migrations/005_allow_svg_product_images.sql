-- Allow generated demo SVG artwork without mutating an applied migration.
UPDATE catalog.catalog_configs
SET config_value = '["image/jpeg","image/png","image/webp","image/avif","image/svg+xml"]'::jsonb,
    updated_at = NOW()
WHERE config_key = 'PRODUCT_IMAGE_ALLOWED_MIME_TYPES';
