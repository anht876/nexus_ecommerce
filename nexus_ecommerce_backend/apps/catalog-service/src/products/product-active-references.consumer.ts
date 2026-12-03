import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { ProductActiveReferenceEntity } from '../database/entities/product-active-reference.entity.js';

@Injectable()
export class ProductActiveReferencesConsumer {
  private readonly logger = new Logger(ProductActiveReferencesConsumer.name);

  constructor(private readonly db: DataSource) {}

  async apply(event: {
    type: 'reference-opened' | 'reference-closed';
    productId: string;
    referenceType: 'ORDER' | 'AUCTION';
    referenceId: string;
    reason?: string;
    sourceEventId?: string;
  }): Promise<void> {
    const repo = this.db.getRepository(ProductActiveReferenceEntity);

    if (event.type === 'reference-opened') {
      await repo
        .createQueryBuilder()
        .insert()
        .into(ProductActiveReferenceEntity)
        .values({
          id: randomUUID(),
          productId: event.productId,
          referenceType: event.referenceType,
          referenceId: event.referenceId,
          isActive: true,
          releasedAt: null,
          reason: event.reason ?? null,
          sourceEventId: event.sourceEventId ?? null,
        })
        .orUpdate(
          [
            'is_active',
            'released_at',
            'reason',
            'source_event_id',
            'updated_at',
          ],
          ['product_id', 'reference_type', 'reference_id'],
        )
        .execute();
      return;
    }

    if (event.type === 'reference-closed') {
      await repo.update(
        {
          productId: event.productId,
          referenceType: event.referenceType,
          referenceId: event.referenceId,
          isActive: true,
        },
        {
          isActive: false,
          releasedAt: new Date(),
          updatedAt: new Date(),
        },
      );
      return;
    }

    this.logger.warn(
      `Unknown reference event type "${(event as { type: string }).type}" for product ${event.productId}`,
    );
  }

  async countActive(productId: string): Promise<number> {
    return this.db.getRepository(ProductActiveReferenceEntity).count({
      where: { productId, isActive: true },
    });
  }
}
