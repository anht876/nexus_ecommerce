import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { CatalogSkuClient } from './catalog-sku.client.js';
import { assertNotSellerPurchase } from './purchase-policy.js';

type CartOwner = { userId: string } | Record<string, never>;

interface CartRow {
  id: string;
  owner_user_id: string | null;
  merged_into_cart_id?: string | null;
  status: string;
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface CartItemRow {
  id: string;
  sku_id: string;
  quantity: number;
  created_at: Date | string;
  updated_at: Date | string;
  last_seen_price_amount: string | null;
  last_seen_price_currency: string | null;
  last_seen_product_snapshot: Record<string, unknown> | null;
  last_seen_at: Date | string | null;
}

interface CartResult {
  cartId: string;
  ownerType: 'USER' | 'GUEST';
  status: string;
  expiresAt: Date | string;
  createdAt: Date | string;
  updatedAt: Date | string;
  items: Array<{
    id: string;
    skuId: string;
    quantity: number;
    lastSeenPrice?: {
      amount: string;
      currency: string;
      product: Record<string, unknown>;
      seenAt: Date | string;
    };
    createdAt: Date | string;
    updatedAt: Date | string;
  }>;
  guestCartToken?: string;
}

@Injectable()
export class CartService {
  private readonly expirationDays: number;
  private readonly maximumItemQuantity: number;

  constructor(
    private readonly db: DataSource,
    config: ConfigService,
    private readonly catalog: CatalogSkuClient,
  ) {
    const expirationDays = Number(
      config.get<string>('CART_EXPIRATION_DAYS') ?? 7,
    );
    if (!Number.isInteger(expirationDays) || expirationDays < 1) {
      throw new Error('CART_EXPIRATION_DAYS must be a positive integer.');
    }
    this.expirationDays = expirationDays;
    const maximumItemQuantity = Number(
      config.get<string>('CART_MAX_ITEM_QUANTITY') ?? 999,
    );
    if (
      !Number.isInteger(maximumItemQuantity) ||
      maximumItemQuantity < 1 ||
      maximumItemQuantity > 2147483647
    ) {
      throw new Error(
        'CART_MAX_ITEM_QUANTITY must be an integer between 1 and 2147483647.',
      );
    }
    this.maximumItemQuantity = maximumItemQuantity;
  }

  async getCart(owner: CartOwner, guestToken?: string): Promise<CartResult> {
    return this.db.transaction(async (manager) => {
      const ensured = await this.ensureCart(manager, owner, guestToken);
      return this.loadCart(manager, ensured.cart, ensured.guestCartToken);
    });
  }

  async addItem(
    owner: CartOwner,
    dto: { skuId: string; quantity: number },
    guestToken?: string,
  ): Promise<CartResult> {
    const skuId = this.validateSkuId(dto.skuId);
    this.validateQuantity(dto.quantity);
    const snapshot = await this.catalog.getActiveSku(skuId);
    if ('userId' in owner) assertNotSellerPurchase(owner.userId, snapshot);
    return this.db.transaction(async (manager) => {
      const ensured = await this.ensureCart(manager, owner, guestToken);
      const inserted = (await manager.query(
        `INSERT INTO commerce.cart_items (
           id, cart_id, sku_id, quantity, last_seen_price_amount,
           last_seen_price_currency, last_seen_product_snapshot, last_seen_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
         ON CONFLICT (cart_id, sku_id)
         DO UPDATE SET
           quantity = commerce.cart_items.quantity + EXCLUDED.quantity,
           last_seen_price_amount = EXCLUDED.last_seen_price_amount,
           last_seen_price_currency = EXCLUDED.last_seen_price_currency,
           last_seen_product_snapshot = EXCLUDED.last_seen_product_snapshot,
           last_seen_at = EXCLUDED.last_seen_at,
           updated_at = NOW()
         WHERE commerce.cart_items.quantity <= $8 - EXCLUDED.quantity
         RETURNING id`,
        [
          randomUUID(),
          ensured.cart.id,
          skuId,
          dto.quantity,
          snapshot.unitPriceAmount,
          snapshot.currencyCode,
          JSON.stringify(snapshot.productSnapshot),
          this.maximumItemQuantity,
        ],
      )) as Array<{ id: string }>;
      if (!inserted[0]) {
        throw new BadRequestException({
          code: 'CART_ITEM_QUANTITY_LIMIT',
          message: `Cart item quantity cannot exceed ${this.maximumItemQuantity}.`,
        });
      }
      const cart = await this.refreshExpiry(manager, ensured.cart.id);
      return this.loadCart(manager, cart, ensured.guestCartToken);
    });
  }

  async updateItem(
    owner: CartOwner,
    skuId: string,
    quantity: number,
    guestToken?: string,
  ): Promise<CartResult> {
    const normalizedSkuId = this.validateSkuId(skuId);
    this.validateQuantity(quantity);
    const snapshot = await this.catalog.getActiveSku(normalizedSkuId);
    if ('userId' in owner) {
      assertNotSellerPurchase(owner.userId, snapshot);
    }
    return this.db.transaction(async (manager) => {
      const ensured = await this.ensureCart(manager, owner, guestToken);
      const result = await manager.query(
        `UPDATE commerce.cart_items
         SET quantity = $3,
             last_seen_price_amount = $4,
             last_seen_price_currency = $5,
             last_seen_product_snapshot = $6::jsonb,
             last_seen_at = NOW(),
             updated_at = NOW()
         WHERE cart_id = $1 AND sku_id = $2
         RETURNING id`,
        [
          ensured.cart.id,
          normalizedSkuId,
          quantity,
          snapshot.unitPriceAmount,
          snapshot.currencyCode,
          JSON.stringify(snapshot.productSnapshot),
        ],
      );
      if (!result[0]) {
        throw new NotFoundException({
          code: 'CART_ITEM_NOT_FOUND',
          message: 'Cart item was not found.',
        });
      }
      const cart = await this.refreshExpiry(manager, ensured.cart.id);
      return this.loadCart(manager, cart, ensured.guestCartToken);
    });
  }

  async removeItem(
    owner: CartOwner,
    skuId: string,
    guestToken?: string,
  ): Promise<CartResult> {
    const normalizedSkuId = this.validateSkuId(skuId);
    return this.db.transaction(async (manager) => {
      const ensured = await this.ensureCart(manager, owner, guestToken);
      const result = await manager.query(
        `DELETE FROM commerce.cart_items
         WHERE cart_id = $1 AND sku_id = $2
         RETURNING id`,
        [ensured.cart.id, normalizedSkuId],
      );
      if (!result[0]) {
        throw new NotFoundException({
          code: 'CART_ITEM_NOT_FOUND',
          message: 'Cart item was not found.',
        });
      }
      const cart = await this.refreshExpiry(manager, ensured.cart.id);
      return this.loadCart(manager, cart, ensured.guestCartToken);
    });
  }

  async mergeGuestCart(
    userId: string,
    guestToken: string,
  ): Promise<CartResult> {
    const guestTokenHash = this.hashGuestToken(guestToken);
    return this.db.transaction(async (manager) => {
      await this.lockOwners(manager, [
        `user:${userId}`,
        `guest:${guestTokenHash}`,
      ]);
      const guestRows = (await manager.query(
        `SELECT * FROM commerce.carts
         WHERE guest_token_hash = $1 AND owner_user_id IS NULL
           AND status = 'ACTIVE' AND expires_at > NOW()
         FOR UPDATE`,
        [guestTokenHash],
      )) as CartRow[];
      const guestCart = guestRows[0];
      if (!guestCart) {
        const convertedRows = (await manager.query(
          `SELECT * FROM commerce.carts
           WHERE guest_token_hash = $1 AND owner_user_id IS NULL AND status = 'CONVERTED'
           FOR UPDATE`,
          [guestTokenHash],
        )) as CartRow[];
        const convertedCart = convertedRows[0];
        if (convertedCart?.merged_into_cart_id) {
          const mergedRows = (await manager.query(
            `SELECT * FROM commerce.carts
             WHERE id = $1 AND owner_user_id = $2`,
            [convertedCart.merged_into_cart_id, userId],
          )) as CartRow[];
          if (mergedRows[0]) return this.loadCart(manager, mergedRows[0]);
        }
        throw new NotFoundException({
          code: 'GUEST_CART_NOT_FOUND',
          message: 'Guest cart is invalid, expired, or already merged.',
        });
      }

      const userCart = await this.findOrCreateUserCart(manager, userId);
      const guestItems = (await manager.query(
        `SELECT id, sku_id, quantity
         FROM commerce.cart_items WHERE cart_id = $1 ORDER BY sku_id FOR UPDATE`,
        [guestCart.id],
      )) as Array<{ id: string; sku_id: string; quantity: number }>;
      const skuIds = guestItems.map((item) => item.sku_id);
      const userItems = skuIds.length
        ? ((await manager.query(
            `SELECT sku_id, quantity FROM commerce.cart_items
           WHERE cart_id = $1 AND sku_id = ANY($2::varchar[]) FOR UPDATE`,
            [userCart.id, skuIds],
          )) as Array<{ sku_id: string; quantity: number }>)
        : [];
      const userQuantities = new Map(
        userItems.map((item) => [item.sku_id, Number(item.quantity)]),
      );
      const snapshots = await Promise.all(
        guestItems.map(async (item) => {
          const snapshot = await this.catalog.getActiveSku(item.sku_id);
          assertNotSellerPurchase(userId, snapshot);
          const requested =
            Number(item.quantity) + (userQuantities.get(item.sku_id) ?? 0);
          if (
            snapshot.availableStock !== undefined &&
            requested > snapshot.availableStock
          ) {
            throw new ConflictException({
              code: 'INSUFFICIENT_STOCK',
              message: `Cannot merge ${item.sku_id}: requested quantity ${requested} exceeds available stock ${snapshot.availableStock}.`,
              details: {
                skuId: item.sku_id,
                requested,
                available: snapshot.availableStock,
              },
            });
          }
          if (requested > this.maximumItemQuantity) {
            throw new ConflictException({
              code: 'CART_ITEM_QUANTITY_LIMIT',
              message: `Cannot merge ${item.sku_id}: combined quantity exceeds ${this.maximumItemQuantity}.`,
              details: {
                skuId: item.sku_id,
                requested,
                maximum: this.maximumItemQuantity,
              },
            });
          }
          return { item, snapshot };
        }),
      );

      for (const { item, snapshot } of snapshots) {
        await manager.query(
          `INSERT INTO commerce.cart_items (
             id, cart_id, sku_id, quantity, last_seen_price_amount,
             last_seen_price_currency, last_seen_product_snapshot, last_seen_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
           ON CONFLICT (cart_id, sku_id)
           DO UPDATE SET
             quantity = commerce.cart_items.quantity + EXCLUDED.quantity,
             last_seen_price_amount = EXCLUDED.last_seen_price_amount,
             last_seen_price_currency = EXCLUDED.last_seen_price_currency,
             last_seen_product_snapshot = EXCLUDED.last_seen_product_snapshot,
             last_seen_at = EXCLUDED.last_seen_at,
             updated_at = NOW()`,
          [
            randomUUID(),
            userCart.id,
            item.sku_id,
            item.quantity,
            snapshot.unitPriceAmount,
            snapshot.currencyCode,
            JSON.stringify(snapshot.productSnapshot),
          ],
        );
      }
      await manager.query(
        `UPDATE commerce.carts
         SET status = 'CONVERTED', merged_into_cart_id = $2, updated_at = NOW()
         WHERE id = $1`,
        [guestCart.id, userCart.id],
      );
      const refreshed = await this.refreshExpiry(manager, userCart.id);
      return this.loadCart(manager, refreshed);
    });
  }

  private async ensureCart(
    manager: EntityManager,
    owner: CartOwner,
    guestToken?: string,
  ): Promise<{ cart: CartRow; guestCartToken?: string }> {
    if ('userId' in owner) {
      await this.lockOwners(manager, [`user:${owner.userId}`]);
      return { cart: await this.findOrCreateUserCart(manager, owner.userId) };
    }

    if (guestToken) {
      const tokenHash = this.hashGuestToken(guestToken);
      await this.lockOwners(manager, [`guest:${tokenHash}`]);
      await manager.query(
        `UPDATE commerce.carts SET status = 'EXPIRED', updated_at = NOW()
         WHERE guest_token_hash = $1 AND status = 'ACTIVE' AND expires_at <= NOW()`,
        [tokenHash],
      );
      const rows = (await manager.query(
        `SELECT * FROM commerce.carts
         WHERE guest_token_hash = $1 AND status = 'ACTIVE' AND expires_at > NOW()
         FOR UPDATE`,
        [tokenHash],
      )) as CartRow[];
      if (!rows[0]) {
        throw new UnauthorizedException({
          code: 'GUEST_CART_TOKEN_INVALID',
          message: 'Guest cart token is invalid or expired.',
        });
      }
      return { cart: rows[0] };
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hashGuestToken(token);
    await this.lockOwners(manager, [`guest:${tokenHash}`]);
    const rows = (await manager.query(
      `INSERT INTO commerce.carts (id, guest_token_hash, status, expires_at)
       VALUES ($1, $2, 'ACTIVE', NOW() + make_interval(days => $3::int))
       RETURNING *`,
      [randomUUID(), tokenHash, this.expirationDays],
    )) as CartRow[];
    return { cart: rows[0], guestCartToken: token };
  }

  private async findOrCreateUserCart(
    manager: EntityManager,
    userId: string,
  ): Promise<CartRow> {
    await manager.query(
      `UPDATE commerce.carts SET status = 'EXPIRED', updated_at = NOW()
       WHERE owner_user_id = $1 AND status = 'ACTIVE' AND expires_at <= NOW()`,
      [userId],
    );
    const existing = (await manager.query(
      `SELECT * FROM commerce.carts
       WHERE owner_user_id = $1 AND status = 'ACTIVE' AND expires_at > NOW()
       FOR UPDATE`,
      [userId],
    )) as CartRow[];
    if (existing[0]) return existing[0];

    const created = (await manager.query(
      `INSERT INTO commerce.carts (id, owner_user_id, status, expires_at)
       VALUES ($1, $2, 'ACTIVE', NOW() + make_interval(days => $3::int))
       RETURNING *`,
      [randomUUID(), userId, this.expirationDays],
    )) as CartRow[];
    return created[0];
  }

  private async refreshExpiry(
    manager: EntityManager,
    cartId: string,
  ): Promise<CartRow> {
    const rows = (await manager.query(
      `UPDATE commerce.carts
       SET expires_at = NOW() + make_interval(days => $2::int), updated_at = NOW()
       WHERE id = $1 AND status = 'ACTIVE'
       RETURNING id, owner_user_id, merged_into_cart_id, status,
                 expires_at, created_at, updated_at`,
      [cartId, this.expirationDays],
    )) as CartRow[];
    const refreshed = rows[0] as CartRow | undefined;
    if (refreshed?.id) {
      return refreshed;
    }

    const current = (await manager.query(
      `SELECT id, owner_user_id, merged_into_cart_id, status,
              expires_at, created_at, updated_at
       FROM commerce.carts WHERE id = $1 AND status = 'ACTIVE'`,
      [cartId],
    )) as CartRow[];
    if (!current[0])
      throw new BadRequestException({
        code: 'CART_NOT_ACTIVE',
        message: 'Cart is no longer active.',
      });
    return current[0];
  }

  private async loadCart(
    manager: EntityManager,
    cart: CartRow,
    guestCartToken?: string,
  ): Promise<CartResult> {
    const items = (await manager.query(
      `SELECT id, sku_id, quantity, created_at, updated_at,
              last_seen_price_amount, last_seen_price_currency,
              last_seen_product_snapshot, last_seen_at
       FROM commerce.cart_items WHERE cart_id = $1 ORDER BY created_at, id`,
      [cart.id],
    )) as CartItemRow[];
    return {
      cartId: cart.id,
      ownerType: cart.owner_user_id ? 'USER' : 'GUEST',
      status: cart.status,
      expiresAt: cart.expires_at,
      createdAt: cart.created_at,
      updatedAt: cart.updated_at,
      items: items.map((item) => ({
        id: item.id,
        skuId: item.sku_id,
        quantity: Number(item.quantity),
        createdAt: item.created_at,
        updatedAt: item.updated_at,
        ...(item.last_seen_price_amount !== null &&
        item.last_seen_price_currency &&
        item.last_seen_at
          ? {
              lastSeenPrice: {
                amount: item.last_seen_price_amount,
                currency: item.last_seen_price_currency,
                product: item.last_seen_product_snapshot ?? {},
                seenAt: item.last_seen_at,
              },
            }
          : {}),
      })),
      ...(guestCartToken ? { guestCartToken } : {}),
    };
  }

  private async lockOwners(
    manager: EntityManager,
    lockKeys: string[],
  ): Promise<void> {
    for (const key of [...lockKeys].sort()) {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [key],
      );
    }
  }

  private hashGuestToken(token: string): string {
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      throw new BadRequestException({
        code: 'GUEST_CART_TOKEN_INVALID',
        message:
          'X-Guest-Cart-Token must be the token returned when the guest cart was created.',
      });
    }
    return createHash('sha256').update(token).digest('hex');
  }

  private validateSkuId(skuId: string): string {
    const normalized = skuId.trim();
    if (!normalized || normalized.length > 255) {
      throw new BadRequestException({
        code: 'SKU_ID_INVALID',
        message:
          'skuId must contain between 1 and 255 non-whitespace characters.',
      });
    }
    return normalized;
  }

  private validateQuantity(quantity: number): void {
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > this.maximumItemQuantity
    ) {
      throw new BadRequestException({
        code: 'CART_QUANTITY_INVALID',
        message: `quantity must be an integer between 1 and ${this.maximumItemQuantity}.`,
      });
    }
  }
}
