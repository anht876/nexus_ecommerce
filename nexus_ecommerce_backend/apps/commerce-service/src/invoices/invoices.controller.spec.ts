import { UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';

describe('InvoicesController', () => {
  let controller: InvoicesController;
  let mockInvoicesService: Partial<InvoicesService>;

  beforeEach(() => {
    mockInvoicesService = {
      generateInvoice: vi.fn(async (userId, orderId) => ({
        id: 'inv-1',
        orderId,
        invoiceNumber: 'INV-20261022-001',
        status: 'PENDING',
        currencyCode: 'VND',
        totalAmount: '100000',
        storageReference: null,
        downloadUrl: null,
        generatedAt: null,
        renderAttempts: 0,
        lastRenderError: null,
        issuedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      })),
      getInvoiceByOrder: vi.fn(async (userId, orderId) => ({
        id: 'inv-1',
        orderId,
        invoiceNumber: 'INV-20261022-001',
        status: 'GENERATED',
        currencyCode: 'VND',
        totalAmount: '100000',
        storageReference: 'invoices://2026/10/INV-20261022-001.txt',
        downloadUrl:
          'http://localhost:3102/invoices/inv-1/download?expires=123&signature=abc',
        generatedAt: new Date().toISOString(),
        renderAttempts: 0,
        lastRenderError: null,
        issuedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      })),
      getInvoiceById: vi.fn(async (userId, id) => ({
        id,
        orderId: 'order-1',
        invoiceNumber: 'INV-20261022-001',
        status: 'GENERATED',
        currencyCode: 'VND',
        totalAmount: '100000',
        storageReference: 'invoices://2026/10/INV-20261022-001.txt',
        downloadUrl:
          'http://localhost:3102/invoices/inv-1/download?expires=123&signature=abc',
        generatedAt: new Date().toISOString(),
        renderAttempts: 0,
        lastRenderError: null,
        issuedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      })),
      retryInvoice: vi.fn(async (userId, id) => ({
        id,
        orderId: 'order-1',
        invoiceNumber: 'INV-20261022-001',
        status: 'GENERATED',
        currencyCode: 'VND',
        totalAmount: '100000',
        storageReference: 'invoices://2026/10/INV-20261022-001.txt',
        downloadUrl:
          'http://localhost:3102/invoices/inv-1/download?expires=123&signature=abc',
        generatedAt: new Date().toISOString(),
        renderAttempts: 1,
        lastRenderError: null,
        issuedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      })),
      downloadInvoice: vi.fn(async () => ({
        buffer: Buffer.from('test invoice', 'utf-8'),
        contentType: 'text/plain; charset=utf-8',
        filename: 'INV-20261022-001.txt',
      })),
    };

    controller = new InvoicesController(mockInvoicesService as InvoicesService);
  });

  it('rejects generateInvoice when user is not authenticated', async () => {
    const unauthenticatedRequest = {} as CartRequest;
    await expect(
      controller.generateInvoice(unauthenticatedRequest, 'order-1'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('calls generateInvoice when user is authenticated', async () => {
    const authenticatedRequest = {
      user: { id: 'user-1', permissions: [] },
    } as CartRequest;

    const result = await controller.generateInvoice(
      authenticatedRequest,
      'order-1',
    );
    expect(result.id).toBe('inv-1');
    expect(mockInvoicesService.generateInvoice).toHaveBeenCalledWith(
      'user-1',
      'order-1',
      [],
    );
  });

  it('calls getInvoiceByOrder with caller user credentials', async () => {
    const authenticatedRequest = {
      user: { id: 'user-1', permissions: ['INVOICE.READ'] },
    } as CartRequest;

    const result = await controller.getInvoiceByOrder(
      authenticatedRequest,
      'order-1',
    );
    expect(result.status).toBe('GENERATED');
    expect(mockInvoicesService.getInvoiceByOrder).toHaveBeenCalledWith(
      'user-1',
      'order-1',
      ['INVOICE.READ'],
    );
  });

  it('streams download file with proper headers', async () => {
    const setHeader = vi.fn();
    const send = vi.fn();
    const mockResponse = { setHeader, send } as unknown as Response;
    const request = {} as CartRequest;

    await controller.downloadInvoice(
      request,
      mockResponse,
      'inv-1',
      '123456',
      'mock_sig',
    );

    expect(setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/plain; charset=utf-8',
    );
    expect(setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="INV-20261022-001.txt"',
    );
    expect(send).toHaveBeenCalledWith(Buffer.from('test invoice', 'utf-8'));
  });
});
