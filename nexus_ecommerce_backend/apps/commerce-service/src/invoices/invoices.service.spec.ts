import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  InvoiceRenderInput,
  InvoiceRenderer,
  RenderedDocument,
} from './invoice-renderer.js';
import { InvoiceStorage, StorageResult } from './invoice-storage.js';
import { InvoicesService, InvoiceRow, OrderRow } from './invoices.service.js';

describe('InvoicesService (NEB-58 / NEX-COM-12)', () => {
  const buyerId = '11111111-1111-4111-8111-111111111111';
  const otherUserId = '22222222-2222-4222-8222-222222222222';
  const orderId = '33333333-3333-4333-8333-333333333333';

  let mockOrder: OrderRow;
  let mockInvoice: InvoiceRow | null;
  let outboxEvents: Array<{ eventType: string; payload: unknown }>;
  let mockRenderer: InvoiceRenderer;
  let mockStorage: InvoiceStorage;
  let service: InvoicesService;
  let rendererShouldFail: boolean;

  beforeEach(() => {
    mockOrder = {
      id: orderId,
      order_number: 'ORD-20261022-001',
      buyer_user_id: buyerId,
      status: 'PAID',
      payment_status: 'PAID',
      currency_code: 'VND',
      address_snapshot: { recipient: 'Nguyen Van A', phone: '0901234567' },
      pricing_snapshot: { subtotal: '100000', total: '100000' },
      subtotal_amount: '100000',
      discount_amount: '0',
      shipping_amount: '0',
      tax_amount: '0',
      total_amount: '100000',
    };

    mockInvoice = null;
    outboxEvents = [];
    rendererShouldFail = false;

    mockRenderer = {
      render: vi.fn(
        async (input: InvoiceRenderInput): Promise<RenderedDocument> => {
          if (rendererShouldFail) {
            throw new Error('PDF render worker timeout');
          }
          return {
            buffer: Buffer.from(`INVOICE ${input.invoiceNumber}`, 'utf-8'),
            contentType: 'text/plain; charset=utf-8',
            filename: `${input.invoiceNumber}.txt`,
          };
        },
      ),
    };

    mockStorage = {
      store: vi.fn(async (filename: string): Promise<StorageResult> => {
        return { storageReference: `invoices://2026/10/${filename}` };
      }),
      getSignedDownloadUrl: vi.fn(
        (invoiceId: string, expiresInSeconds = 900) => {
          return `http://localhost:3102/invoices/${invoiceId}/download?expires=${Math.floor(Date.now() / 1000) + expiresInSeconds}&signature=mock_sig`;
        },
      ),
      verifySignedToken: vi.fn(
        (_id: string, expires: number, signature: string) => {
          return (
            signature === 'valid_signature' &&
            expires > Math.floor(Date.now() / 1000)
          );
        },
      ),
      read: vi.fn(async (ref: string) => {
        return ref ? Buffer.from('mock file content', 'utf-8') : null;
      }),
    };

    const mockDb = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        if (sql.includes('FROM commerce.orders')) {
          if (params[0] === orderId) return [mockOrder];
          return [];
        }

        if (sql.includes('FROM commerce.order_items')) {
          return [
            {
              id: 'item-1',
              sku_id: 'SKU-001',
              product_snapshot: { name: 'Áo thun Nexus' },
              quantity: 2,
              unit_price_amount: '50000',
              line_total_amount: '100000',
            },
          ];
        }

        if (
          sql.includes('FROM commerce.invoices') &&
          sql.includes('order_id = $1')
        ) {
          return mockInvoice ? [mockInvoice] : [];
        }

        if (sql.includes('FROM commerce.invoices') && sql.includes('id = $1')) {
          return mockInvoice && mockInvoice.id === params[0]
            ? [mockInvoice]
            : [];
        }

        if (sql.includes('INSERT INTO commerce.invoices')) {
          mockInvoice = {
            id: params[0] as string,
            order_id: params[1] as string,
            invoice_number: params[2] as string,
            status: 'PENDING',
            currency_code: params[3] as string,
            billing_snapshot: JSON.parse(params[4] as string),
            order_snapshot: JSON.parse(params[5] as string),
            total_amount: params[6] as string,
            storage_reference: null,
            generated_at: null,
            render_attempts: 0,
            last_render_error: null,
            issued_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
          };
          return [mockInvoice];
        }

        if (
          sql.includes('UPDATE commerce.invoices SET status = $2') ||
          sql.includes("status = 'GENERATING'")
        ) {
          if (mockInvoice) mockInvoice.status = 'GENERATING';
          return [{ id: mockInvoice?.id }];
        }

        if (sql.includes("status = 'FAILED'")) {
          if (mockInvoice) {
            mockInvoice.status = 'FAILED';
            mockInvoice.render_attempts += 1;
            mockInvoice.last_render_error = params[1] as string;
          }
          return [{ id: mockInvoice?.id }];
        }

        return [];
      }),
      transaction: vi.fn(
        async (cb: (manager: EntityManager) => Promise<unknown>) => {
          const manager = {
            query: vi.fn(async (sql: string, params: unknown[] = []) => {
              if (sql.includes("status = 'GENERATED'")) {
                if (mockInvoice) {
                  mockInvoice.status = 'GENERATED';
                  mockInvoice.storage_reference = params[1] as string;
                  mockInvoice.generated_at = new Date();
                }
                return [{ id: mockInvoice?.id }];
              }

              if (sql.includes('INSERT INTO commerce.outbox_events')) {
                outboxEvents.push({
                  eventType: params[1] as string,
                  payload: JSON.parse(params[3] as string),
                });
                return [{ id: 'outbox-1' }];
              }

              return [];
            }),
          } as unknown as EntityManager;
          return cb(manager);
        },
      ),
    } as unknown as DataSource;

    service = new InvoicesService(mockDb, mockRenderer, mockStorage);
  });

  describe('AC 1 & 4: Permission checking by order participant', () => {
    it('allows the buyer of the order to generate and view the invoice', async () => {
      const response = await service.generateInvoice(buyerId, orderId);
      expect(response.orderId).toBe(orderId);
      expect(response.status).toBe('PENDING');
      expect(response.invoiceNumber).toMatch(/^INV-/);
    });

    it('rejects an unrelated buyer with 403 Forbidden', async () => {
      await expect(
        service.generateInvoice(otherUserId, orderId),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows a staff or admin user to access and generate the invoice', async () => {
      const response = await service.generateInvoice(otherUserId, orderId, [
        'INVOICE.MANAGE',
      ]);
      expect(response.orderId).toBe(orderId);
    });
  });

  describe('AC 1 & 4: Duplicate request handling (Idempotency)', () => {
    it('returns the same invoice without creating duplicates on repeated requests', async () => {
      // First generation
      const first = await service.generateInvoice(buyerId, orderId);
      expect(first.status).toBe('PENDING');

      // Second generation attempt
      const second = await service.generateInvoice(buyerId, orderId);
      expect(second.id).toBe(first.id);
      expect(second.invoiceNumber).toBe(first.invoiceNumber);
    });
  });

  describe('Order eligibility', () => {
    it('rejects invoice generation if order is not paid', async () => {
      mockOrder.payment_status = 'UNPAID';
      mockOrder.status = 'PENDING_PAYMENT';

      await expect(service.generateInvoice(buyerId, orderId)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('AC 2: Async rendering & signed URL only when ready', () => {
    it('does not return a download link when document is still pending', async () => {
      const response = await service.generateInvoice(buyerId, orderId);
      expect(response.status).toBe('PENDING');
      expect(response.storageReference).toBeNull();
      expect(response.downloadUrl).toBeNull();
    });

    it('returns a valid signed download URL once status is GENERATED', async () => {
      await service.generateInvoice(buyerId, orderId);
      // Wait for async render task
      await service.renderAndPersist(mockInvoice!.id);

      const ready = await service.getInvoiceByOrder(buyerId, orderId);
      expect(ready.status).toBe('GENERATED');
      expect(ready.storageReference).toContain('invoices://');
      expect(ready.downloadUrl).toContain('/download?expires=');
      expect(ready.generatedAt).not.toBeNull();
    });
  });

  describe('AC 2 & 4: Renderer failure and retry', () => {
    it('marks invoice as FAILED with error message and incremented attempts on renderer failure', async () => {
      rendererShouldFail = true;
      await service.generateInvoice(buyerId, orderId);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(mockInvoice!.status).toBe('FAILED');
      expect(mockInvoice!.render_attempts).toBe(1);
      expect(mockInvoice!.last_render_error).toBe('PDF render worker timeout');
      expect(mockInvoice!.storage_reference).toBeNull();
    });

    it('succeeds on retry once renderer is operational and transitions to GENERATED', async () => {
      // First attempt fails
      rendererShouldFail = true;
      await service.generateInvoice(buyerId, orderId);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockInvoice!.status).toBe('FAILED');

      // Second attempt (retry) succeeds
      rendererShouldFail = false;
      const retryResult = await service.retryInvoice(buyerId, mockInvoice!.id);
      expect(retryResult.status).toBe('GENERATED');
      expect(mockInvoice!.status).toBe('GENERATED');
      expect(mockInvoice!.storage_reference).not.toBeNull();
    });
  });

  describe('AC 3: Events & Notifications timing', () => {
    it('does NOT emit InvoiceGenerated or notification events when render fails', async () => {
      rendererShouldFail = true;
      await service.generateInvoice(buyerId, orderId);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(outboxEvents.length).toBe(0);
    });

    it('emits InvoiceGenerated and notification requested events strictly AFTER generated', async () => {
      rendererShouldFail = false;
      await service.generateInvoice(buyerId, orderId);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(outboxEvents.length).toBe(2);

      const invoiceGeneratedEvent = outboxEvents.find(
        (e) => e.eventType === 'commerce.invoice.generated',
      );
      expect(invoiceGeneratedEvent).toBeDefined();
      expect(
        (invoiceGeneratedEvent?.payload as { orderId: string }).orderId,
      ).toBe(orderId);

      const notificationEvent = outboxEvents.find(
        (e) => e.eventType === 'commerce.notification.invoice_ready',
      );
      expect(notificationEvent).toBeDefined();
      expect(
        (notificationEvent?.payload as { recipientUserId: string })
          .recipientUserId,
      ).toBe(buyerId);
    });
  });

  describe('Signed URL download validation', () => {
    it('downloads successfully with a valid signed token', async () => {
      await service.generateInvoice(buyerId, orderId);
      await service.renderAndPersist(mockInvoice!.id);

      const file = await service.downloadInvoice(mockInvoice!.id, {
        expires: String(Math.floor(Date.now() / 1000) + 900),
        signature: 'valid_signature',
      });

      expect(file.buffer).toBeDefined();
      expect(file.contentType).toBe('text/plain; charset=utf-8');
      expect(file.filename).toBe(`${mockInvoice!.invoice_number}.txt`);
    });

    it('rejects download when signed token is invalid or expired', async () => {
      await service.generateInvoice(buyerId, orderId);
      await service.renderAndPersist(mockInvoice!.id);

      await expect(
        service.downloadInvoice(mockInvoice!.id, {
          expires: '1000',
          signature: 'invalid_signature',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
