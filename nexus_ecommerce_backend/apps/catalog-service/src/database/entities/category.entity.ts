import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';

@Entity({ schema: 'catalog', name: 'categories' })
@Index('idx_categories_parent', ['parentId'], { where: 'is_deleted = FALSE' })
@Index('idx_categories_depth', ['depth'], { where: 'is_deleted = FALSE' })
@Index('idx_categories_sort', ['sortOrder', 'name'], {
  where: 'is_deleted = FALSE',
})
export class CategoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'varchar', length: 220 })
  @Index('idx_categories_slug_active', {
    unique: true,
    where: 'is_deleted = FALSE',
  })
  slug!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ name: 'parent_id', type: 'uuid', nullable: true })
  parentId!: string | null;

  @Column({ type: 'integer', default: 0 })
  depth!: number;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  sortOrder!: number;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => CategoryEntity, (cat) => cat.children, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'parent_id' })
  parent!: Relation<CategoryEntity> | null;

  @OneToMany(() => CategoryEntity, (cat) => cat.parent)
  children!: Relation<CategoryEntity>[];
}
