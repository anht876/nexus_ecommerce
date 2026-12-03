import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { ImagePolicy } from '../common/catalog-config.service.js';

type UploadedFile = {
  buffer: Buffer;
  mimetype: string;
  size: number;
};

export type StoredProductImage = {
  storageKey: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
};

@Injectable()
export class ProductImageUploadService {
  constructor(private readonly config: ConfigService) {}

  async remove(storageKey: string): Promise<void> {
    const { baseUrl, serviceRoleKey, bucket } = this.getStorageConfig();
    const response = await fetch(
      `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`,
      {
        method: 'POST',
        headers: this.getStorageHeaders(serviceRoleKey),
        body: JSON.stringify({ prefixes: [storageKey] }),
      },
    );

    if (!response.ok && response.status !== 404) {
      throw new InternalServerErrorException({
        code: 'PRODUCT_IMAGE_STORAGE_DELETE_FAILED',
        message: 'Could not remove product image from storage.',
      });
    }
  }

  async store(
    productId: string,
    file: UploadedFile,
    policy: ImagePolicy,
  ): Promise<StoredProductImage> {
    const mimeType = this.detectMimeType(file.buffer);
    if (!mimeType || !policy.allowedMimeTypes.includes(mimeType)) {
      throw new BadRequestException({
        code: 'PRODUCT_IMAGE_MIME_TYPE_NOT_ALLOWED',
        message: 'Only JPEG, PNG, WebP or AVIF images are supported.',
      });
    }
    if (file.size > policy.maxSizeBytes) {
      throw new BadRequestException({
        code: 'PRODUCT_IMAGE_TOO_LARGE',
        message: `Image size ${file.size} bytes exceeds the ${policy.maxSizeBytes}-byte limit.`,
      });
    }

    const extension = mimeType.split('/')[1].replace('jpeg', 'jpg');
    const storageKey = `products/${productId}/${randomUUID()}.${extension}`;
    const { baseUrl, serviceRoleKey, bucket } = this.getStorageConfig();
    const response = await fetch(
      `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${this.encodePath(storageKey)}`,
      {
        method: 'POST',
        headers: {
          ...this.getStorageHeaders(serviceRoleKey),
          'Content-Type': mimeType,
          'x-upsert': 'false',
        },
        body: file.buffer,
      },
    );

    if (!response.ok) {
      throw new InternalServerErrorException({
        code: 'PRODUCT_IMAGE_STORAGE_UPLOAD_FAILED',
        message: 'Could not upload product image to storage.',
      });
    }

    return {
      storageKey,
      url: `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${this.encodePath(storageKey)}`,
      mimeType,
      sizeBytes: file.size,
      checksum: createHash('sha256').update(file.buffer).digest('hex'),
    };
  }

  private getStorageConfig(): {
    baseUrl: string;
    serviceRoleKey: string;
    bucket: string;
  } {
    const baseUrl = this.config
      .get<string>('SUPABASE_URL')
      ?.replace(/\/+$/, '');
    const serviceRoleKey = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    const bucket = this.config.get<string>('SUPABASE_STORAGE_BUCKET');

    if (!baseUrl || !serviceRoleKey || !bucket) {
      throw new InternalServerErrorException({
        code: 'PRODUCT_IMAGE_STORAGE_NOT_CONFIGURED',
        message: 'Product image storage is not configured.',
      });
    }

    return { baseUrl, serviceRoleKey, bucket };
  }

  private getStorageHeaders(serviceRoleKey: string): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${serviceRoleKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ['apikey']: serviceRoleKey,
    };
    return headers;
  }

  private encodePath(path: string): string {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  private detectMimeType(buffer: Buffer): string | null {
    if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
      return 'image/jpeg';
    }
    if (
      buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
      return 'image/png';
    }
    if (
      buffer.subarray(0, 4).toString() === 'RIFF' &&
      buffer.subarray(8, 12).toString() === 'WEBP'
    ) {
      return 'image/webp';
    }
    if (buffer.subarray(4, 8).toString() === 'ftyp') {
      const brand = buffer.subarray(8, 12).toString();
      if (brand === 'avif' || brand === 'avis') return 'image/avif';
    }
    return null;
  }
}
