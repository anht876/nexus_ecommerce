import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In } from 'typeorm';
import { CatalogConfigEntity } from '../database/entities/catalog-config.entity.js';

export interface ImagePolicy {
  maxCount: number;
  maxSizeBytes: number;
  allowedMimeTypes: string[];
  allowExternalUrl: boolean;
  urlHostAllowlist: string[];
  requireStorageKeyForManaged: boolean;
}

const CONFIG_KEYS = [
  'PRODUCT_IMAGE_MAX_COUNT',
  'PRODUCT_IMAGE_MAX_SIZE_BYTES',
  'PRODUCT_IMAGE_ALLOWED_MIME_TYPES',
  'PRODUCT_IMAGE_ALLOW_EXTERNAL_URL',
  'PRODUCT_IMAGE_URL_HOST_ALLOWLIST',
  'PRODUCT_IMAGE_REQUIRE_STORAGE_KEY_FOR_MANAGED',
] as const;

const BASELINE_POLICY: ImagePolicy = {
  maxCount: 5,
  maxSizeBytes: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
  allowExternalUrl: false,
  urlHostAllowlist: [
    'cdn.nexus.vn',
    'storage.nexus.vn',
    'images.nexus.vn',
    'localhost',
  ],
  requireStorageKeyForManaged: false,
};

@Injectable()
export class CatalogConfigService {
  private readonly logger = new Logger(CatalogConfigService.name);
  private readonly CACHE_TTL_MS = 30_000;
  private cache: { value: ImagePolicy; at: number } | null = null;

  constructor(
    private readonly db: DataSource,
    private readonly env: ConfigService,
  ) {}

  async getImagePolicy(): Promise<ImagePolicy> {
    if (this.cache && Date.now() - this.cache.at < this.CACHE_TTL_MS) {
      return this.cache.value;
    }

    let rows: CatalogConfigEntity[] = [];
    try {
      rows = await this.db.getRepository(CatalogConfigEntity).find({
        where: { configKey: In([...CONFIG_KEYS]) },
      });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '42P01') {
        this.logger.warn(
          'catalog.catalog_configs is missing (42P01) — using baseline image policy. ' +
            'Apply catalog migration 014 before enabling the product image endpoints.',
        );
      } else {
        throw err;
      }
    }

    const map = new Map<string, unknown>();
    for (const row of rows) map.set(row.configKey, row.configValue);

    const policy: ImagePolicy = {
      maxCount: this.toPositiveInt(
        map.get('PRODUCT_IMAGE_MAX_COUNT'),
        BASELINE_POLICY.maxCount,
      ),
      maxSizeBytes: this.toPositiveInt(
        map.get('PRODUCT_IMAGE_MAX_SIZE_BYTES'),
        BASELINE_POLICY.maxSizeBytes,
      ),
      allowedMimeTypes: this.toStringArray(
        map.get('PRODUCT_IMAGE_ALLOWED_MIME_TYPES'),
        BASELINE_POLICY.allowedMimeTypes,
      ),
      allowExternalUrl: this.toBool(
        map.get('PRODUCT_IMAGE_ALLOW_EXTERNAL_URL'),
        BASELINE_POLICY.allowExternalUrl,
      ),
      urlHostAllowlist: this.getImageHostAllowlist(
        map.get('PRODUCT_IMAGE_URL_HOST_ALLOWLIST'),
      ),
      requireStorageKeyForManaged: this.toBool(
        map.get('PRODUCT_IMAGE_REQUIRE_STORAGE_KEY_FOR_MANAGED'),
        BASELINE_POLICY.requireStorageKeyForManaged,
      ),
    };

    this.cache = { value: policy, at: Date.now() };
    return policy;
  }

  private getImageHostAllowlist(input: unknown): string[] {
    const configuredHosts = this.toStringArray(input, []);
    return configuredHosts.length > 0
      ? this.addSupabaseHost(configuredHosts)
      : this.getDefaultImageHosts();
  }

  private addSupabaseHost(hosts: string[]): string[] {
    const supabaseHost = this.extractHost(
      this.env.get<string>('SUPABASE_URL') || '',
    );
    if (!supabaseHost || hosts.includes(supabaseHost)) return hosts;
    return [...hosts, supabaseHost];
  }

  private getDefaultImageHosts(): string[] {
    const supabaseUrl = this.env.get<string>('SUPABASE_URL');
    const supabaseHost = supabaseUrl ? this.extractHost(supabaseUrl) : null;

    return supabaseHost
      ? [...BASELINE_POLICY.urlHostAllowlist, supabaseHost]
      : BASELINE_POLICY.urlHostAllowlist;
  }

  private extractHost(input: string): string | null {
    try {
      return new URL(input).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  private toPositiveInt(input: unknown, fallback: number): number {
    const n = typeof input === 'number' ? input : Number(input);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  }

  private toBool(input: unknown, fallback: boolean): boolean {
    if (input === true || input === 'true') return true;
    if (input === false || input === 'false') return false;
    return fallback;
  }

  private toStringArray(input: unknown, fallback: string[]): string[] {
    if (Array.isArray(input) && input.every((v) => typeof v === 'string')) {
      return input.map((v) => v.toLowerCase());
    }
    return fallback;
  }
}
