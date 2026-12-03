-- Allow the explicit public image host used by the 30-product demo manifest.
UPDATE catalog.catalog_configs
SET config_value = (
  SELECT jsonb_agg(DISTINCT value)
  FROM jsonb_array_elements(config_value || '["images.unsplash.com"]'::jsonb)
)
WHERE config_key = 'PRODUCT_IMAGE_URL_HOST_ALLOWLIST';
