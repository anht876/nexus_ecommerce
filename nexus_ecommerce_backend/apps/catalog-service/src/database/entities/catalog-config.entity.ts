import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity({ schema: 'catalog', name: 'catalog_configs' })
export class CatalogConfigEntity {
  @PrimaryColumn({ name: 'config_key', type: 'varchar', length: 120 })
  configKey!: string;

  @Column({ name: 'config_value', type: 'jsonb' })
  configValue!: unknown;

  @Column({ type: 'text', default: '' })
  description!: string;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy!: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
