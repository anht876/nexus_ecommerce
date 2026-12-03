ALTER TABLE commerce.payments
  ADD COLUMN provider_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT payments_provider_metadata_object
    CHECK (jsonb_typeof(provider_metadata) = 'object');
