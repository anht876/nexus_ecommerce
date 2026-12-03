import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { INVOICE_RENDERER, InvoiceRenderer } from './invoice-renderer.js';
import { INVOICE_STORAGE, InvoiceStorage } from './invoice-storage.js';

export interface InvoiceRow {
  id: string;
  order_id: string;
  invoice_number: string;
  status:
    'PENDING' | 'GENERATING' | 'GENERATED' | 'FAILED' | 'ISSUED' | 'VOIDED';
  currency_code: string;
  billing_snapshot: Record<string, unknown> | string;
  order_snapshot: Record<string, unknown> | string;
  total_amount: string;
  storage_reference: string | null;
  generated_at: Date | string | null;
  render_attempts: number;
  last_render_error: string | null;
  issued_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface OrderRow {
  id: string;
  order_number: string;
  buyer_user_id: string;
  status: string;
  payment_status: string;
  currency_code: string;
  address_snapshot: Record<string, unknown> | string;
  pricing_snapshot: Record<string, unknown> | string;
  subtotal_amount: string;
  discount_amount: string;
  shipping_amount: string;
  tax_amount: string;
  total_amount: string;
}

export interface OrderItemRow {
  id: string;
  sku_id: string;
  product_snapshot: Record<string, unknown> | string;
  quantity: number;
  unit_price_amount: string;
  line_total_amount: string;
}

export interface InvoiceResponse {
  id: string;
  orderId: string;
  invoiceNumber: string;
  status: string;
  currencyCode: string;
  totalAmount: string;
  storageReference: string | null;
  downloadUrl: string | null;
  generatedAt: string | null;
  renderAttempts: number;
  lastRenderError: string | null;
  issuedAt: string;
  createdAt: string;
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly db: DataSource,
    @Inject(INVOICE_RENDERER)
    private readonly renderer: InvoiceRenderer,
    @Inject(INVOICE_STORAGE)
    private readonly storage: InvoiceStorage,
  ) {}

  async generateInvoice(
    userId: string,
    orderId: string,
    permissions: string[] = [],
  ): Promise<InvoiceResponse> {
    const order = await this.getOrder(orderId);
    this.assertParticipantPermission(userId, order, permissions);

    const isPaid =
      order.payment_status === 'PAID' ||
      ['PAID', 'PROCESSING', 'SHIPPED', 'COMPLETED'].includes(order.status);
    if (!isPaid) {
      throw new BadRequestException({
        code: 'ORDER_NOT_PAID',
        message: 'Order must be paid before generating an invoice.',
      });
    }

    // Check for existing invoice (idempotent / duplicate request handling)
    const existing = await this.findActiveInvoiceByOrder(orderId);
    if (existing) {
      const needsRender =
        existing.status === 'FAILED' ||
        (['GENERATED', 'ISSUED'].includes(existing.status) &&
          !existing.storage_reference);
      if (needsRender) {
        await this.renderAndPersist(existing.id);
        const refreshed = await this.getInvoiceRowById(existing.id);
        return this.toResponse(refreshed ?? existing);
      }
      return this.toResponse(existing);
    }

    const items = await this.getOrderItems(orderId);
    const invoiceNumber = this.generateInvoiceNumber(order.order_number);
    const invoiceId = randomUUID();

    const billingSnapshot =
      typeof order.address_snapshot === 'string'
        ? JSON.parse(order.address_snapshot)
        : order.address_snapshot;

    const orderSnapshot = {
      subtotalAmount: order.subtotal_amount,
      discountAmount: order.discount_amount,
      shippingAmount: order.shipping_amount,
      taxAmount: order.tax_amount,
      totalAmount: order.total_amount,
      items: items.map((item) => ({
        skuId: item.sku_id,
        quantity: item.quantity,
        unitPriceAmount: item.unit_price_amount,
        lineTotalAmount: item.line_total_amount,
        productSnapshot:
          typeof item.product_snapshot === 'string'
            ? JSON.parse(item.product_snapshot)
            : item.product_snapshot,
      })),
    };

    const insertedRows = (await this.db.query(
      `INSERT INTO commerce.invoices (
         id, order_id, invoice_number, status, currency_code,
         billing_snapshot, order_snapshot, total_amount, issued_at, created_at, updated_at
       )
       VALUES ($1, $2, $3, 'PENDING', $4, $5::jsonb, $6::jsonb, $7, NOW(), NOW(), NOW())
       ON CONFLICT (order_id) WHERE status NOT IN ('VOIDED', 'FAILED')
       DO NOTHING
       RETURNING *`,
      [
        invoiceId,
        order.id,
        invoiceNumber,
        order.currency_code,
        JSON.stringify(billingSnapshot),
        JSON.stringify(orderSnapshot),
        order.total_amount,
      ],
    )) as InvoiceRow[];

    const invoice =
      insertedRows[0] ?? (await this.findActiveInvoiceByOrder(orderId));
    if (!invoice) {
      throw new Error('Failed to create or retrieve invoice record.');
    }

    // Async render task
    void this.renderAndPersist(invoice.id);

    return this.toResponse(invoice);
  }

  async getInvoiceByOrder(
    userId: string,
    orderId: string,
    permissions: string[] = [],
  ): Promise<InvoiceResponse> {
    const order = await this.getOrder(orderId);
    this.assertParticipantPermission(userId, order, permissions);

    const invoice = await this.findActiveInvoiceByOrder(orderId);
    if (!invoice) {
      throw new NotFoundException({
        code: 'INVOICE_NOT_FOUND',
        message: 'No active invoice found for this order.',
      });
    }

    return this.toResponse(invoice);
  }

  async getInvoiceById(
    userId: string,
    invoiceId: string,
    permissions: string[] = [],
  ): Promise<InvoiceResponse> {
    const invoice = await this.getInvoiceRowById(invoiceId);
    if (!invoice) {
      throw new NotFoundException({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found.',
      });
    }

    const order = await this.getOrder(invoice.order_id);
    this.assertParticipantPermission(userId, order, permissions);

    return this.toResponse(invoice);
  }

  async retryInvoice(
    userId: string,
    invoiceId: string,
    permissions: string[] = [],
  ): Promise<InvoiceResponse> {
    const invoice = await this.getInvoiceRowById(invoiceId);
    if (!invoice) {
      throw new NotFoundException({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found.',
      });
    }

    const order = await this.getOrder(invoice.order_id);
    this.assertParticipantPermission(userId, order, permissions);

    if (invoice.status === 'GENERATED' || invoice.status === 'ISSUED') {
      return this.toResponse(invoice);
    }

    await this.renderAndPersist(invoiceId);
    const updated = await this.getInvoiceRowById(invoiceId);
    return this.toResponse(updated ?? invoice);
  }

  async downloadInvoice(
    invoiceId: string,
    queryParams?: { expires?: string; signature?: string },
    user?: { id: string; permissions?: string[] },
  ): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
    const invoice = await this.getInvoiceRowById(invoiceId);
    if (!invoice) {
      throw new NotFoundException({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found.',
      });
    }

    const hasSignature = queryParams?.signature && queryParams?.expires;
    if (hasSignature) {
      const isValid = this.storage.verifySignedToken(
        invoiceId,
        Number(queryParams.expires),
        queryParams.signature ?? '',
      );
      if (!isValid) {
        throw new UnauthorizedException({
          code: 'INVALID_OR_EXPIRED_DOWNLOAD_LINK',
          message: 'The download link is invalid or has expired.',
        });
      }
    } else if (user) {
      const order = await this.getOrder(invoice.order_id);
      this.assertParticipantPermission(user.id, order, user.permissions ?? []);
    } else {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED_INVOICE_DOWNLOAD',
        message: 'Missing valid download signature or authentication token.',
      });
    }

    if (invoice.status !== 'GENERATED' && invoice.status !== 'ISSUED') {
      throw new NotFoundException({
        code: 'DOCUMENT_NOT_READY',
        message: 'Invoice document is not ready yet.',
      });
    }

    if (!invoice.storage_reference) {
      throw new NotFoundException({
        code: 'DOCUMENT_STORAGE_MISSING',
        message: 'Invoice document storage reference not found.',
      });
    }

    const buffer = await this.storage.read(invoice.storage_reference);
    if (!buffer) {
      throw new NotFoundException({
        code: 'DOCUMENT_NOT_FOUND_IN_STORAGE',
        message: 'Invoice file could not be found in storage.',
      });
    }

    return {
      buffer,
      contentType: 'text/plain; charset=utf-8',
      filename: `${invoice.invoice_number}.txt`,
    };
  }

  async renderAndPersist(invoiceId: string): Promise<void> {
    const invoice = await this.getInvoiceRowById(invoiceId);
    if (
      !invoice ||
      (['GENERATED', 'ISSUED'].includes(invoice.status) &&
        invoice.storage_reference)
    ) {
      return;
    }

    const order = await this.getOrder(invoice.order_id);
    const billingSnapshot =
      typeof invoice.billing_snapshot === 'string'
        ? JSON.parse(invoice.billing_snapshot)
        : invoice.billing_snapshot;
    const orderSnapshot =
      typeof invoice.order_snapshot === 'string'
        ? JSON.parse(invoice.order_snapshot)
        : invoice.order_snapshot;

    await this.db.query(
      `UPDATE commerce.invoices
       SET status = 'GENERATING', updated_at = NOW()
       WHERE id = $1`,
      [invoiceId],
    );

    try {
      const rendered = await this.renderer.render({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoice_number,
        orderId: order.id,
        orderNumber: order.order_number,
        buyerUserId: order.buyer_user_id,
        totalAmount: invoice.total_amount,
        currencyCode: invoice.currency_code,
        billingSnapshot,
        orderSnapshot,
        issuedAt: invoice.issued_at,
      });

      const { storageReference } = await this.storage.store(
        rendered.filename,
        rendered.buffer,
      );

      await this.db.transaction(async (manager: EntityManager) => {
        await manager.query(
          `UPDATE commerce.invoices
           SET status = 'GENERATED',
               storage_reference = $2,
               generated_at = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [invoiceId, storageReference],
        );

        // Emit 'commerce.invoice.generated' (InvoiceGenerated) outbox event
        await manager.query(
          `INSERT INTO commerce.outbox_events (
             id, event_type, aggregate_type, aggregate_id, payload
           )
           VALUES ($1, $2, 'INVOICE', $3, $4::jsonb)`,
          [
            randomUUID(),
            'commerce.invoice.generated',
            invoiceId,
            JSON.stringify({
              invoiceId,
              invoiceNumber: invoice.invoice_number,
              orderId: order.id,
              orderNumber: order.order_number,
              buyerUserId: order.buyer_user_id,
              storageReference,
              totalAmount: invoice.total_amount,
              currencyCode: invoice.currency_code,
              generatedAt: new Date().toISOString(),
            }),
          ],
        );

        // Emit notification request event - strictly after generated
        const downloadUrl = this.storage.getSignedDownloadUrl(invoiceId);
        await manager.query(
          `INSERT INTO commerce.outbox_events (
             id, event_type, aggregate_type, aggregate_id, payload
           )
           VALUES ($1, $2, 'INVOICE', $3, $4::jsonb)`,
          [
            randomUUID(),
            'commerce.notification.invoice_ready',
            invoiceId,
            JSON.stringify({
              recipientUserId: order.buyer_user_id,
              notificationType: 'INVOICE_GENERATED',
              invoiceId,
              invoiceNumber: invoice.invoice_number,
              orderId: order.id,
              downloadUrl,
            }),
          ],
        );
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      await this.db.query(
        `UPDATE commerce.invoices
         SET status = 'FAILED',
             render_attempts = render_attempts + 1,
             last_render_error = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [invoiceId, errorMessage],
      );
    }
  }

  private async getOrder(orderId: string): Promise<OrderRow> {
    const rows = (await this.db.query(
      `SELECT id, order_number, buyer_user_id, status, payment_status,
              currency_code, address_snapshot, pricing_snapshot,
              subtotal_amount, discount_amount, shipping_amount, tax_amount, total_amount
       FROM commerce.orders
       WHERE id = $1`,
      [orderId],
    )) as OrderRow[];

    if (!rows[0]) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order was not found.',
      });
    }
    return rows[0];
  }

  private async getOrderItems(orderId: string): Promise<OrderItemRow[]> {
    return (await this.db.query(
      `SELECT id, sku_id, product_snapshot, quantity, unit_price_amount, line_total_amount
       FROM commerce.order_items
       WHERE order_id = $1
       ORDER BY id ASC`,
      [orderId],
    )) as OrderItemRow[];
  }

  private async findActiveInvoiceByOrder(
    orderId: string,
  ): Promise<InvoiceRow | null> {
    const rows = (await this.db.query(
      `SELECT id, order_id, invoice_number, status, currency_code,
              billing_snapshot, order_snapshot, total_amount, storage_reference,
              generated_at, render_attempts, last_render_error, issued_at, created_at, updated_at
       FROM commerce.invoices
       WHERE order_id = $1 AND status <> 'VOIDED'
       ORDER BY created_at DESC
       LIMIT 1`,
      [orderId],
    )) as InvoiceRow[];
    return rows[0] ?? null;
  }

  private async getInvoiceRowById(
    invoiceId: string,
  ): Promise<InvoiceRow | null> {
    const rows = (await this.db.query(
      `SELECT id, order_id, invoice_number, status, currency_code,
              billing_snapshot, order_snapshot, total_amount, storage_reference,
              generated_at, render_attempts, last_render_error, issued_at, created_at, updated_at
       FROM commerce.invoices
       WHERE id = $1`,
      [invoiceId],
    )) as InvoiceRow[];
    return rows[0] ?? null;
  }

  private assertParticipantPermission(
    userId: string,
    order: OrderRow,
    permissions: string[],
  ): void {
    const isOwner = order.buyer_user_id === userId;
    const isStaff =
      permissions.includes('INVOICE.MANAGE') ||
      permissions.includes('INVOICE.READ') ||
      permissions.includes('ORDER.READ') ||
      permissions.includes('ADMIN');

    if (!isOwner && !isStaff) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_INVOICE_ACCESS',
        message: 'You are not permitted to access this invoice.',
      });
    }
  }

  private generateInvoiceNumber(orderNumber: string): string {
    const date = new Date();
    const dateStr = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
    const rand = randomBytes(2).toString('hex').toUpperCase();
    return `INV-${dateStr}-${orderNumber.slice(-6).toUpperCase()}-${rand}`;
  }

  private toResponse(row: InvoiceRow): InvoiceResponse {
    const isReady =
      (row.status === 'GENERATED' || row.status === 'ISSUED') &&
      Boolean(row.storage_reference);

    return {
      id: row.id,
      orderId: row.order_id,
      invoiceNumber: row.invoice_number,
      status: row.status,
      currencyCode: row.currency_code,
      totalAmount: row.total_amount,
      storageReference: isReady ? row.storage_reference : null,
      downloadUrl: isReady ? this.storage.getSignedDownloadUrl(row.id) : null,
      generatedAt: row.generated_at
        ? new Date(row.generated_at).toISOString()
        : null,
      renderAttempts: row.render_attempts ?? 0,
      lastRenderError: row.last_render_error ?? null,
      issuedAt: new Date(row.issued_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
    };
  }
}
