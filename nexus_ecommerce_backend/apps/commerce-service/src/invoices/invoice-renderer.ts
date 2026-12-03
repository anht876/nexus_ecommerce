import { Injectable } from '@nestjs/common';

export interface InvoiceRenderInput {
  invoiceId: string;
  invoiceNumber: string;
  orderId: string;
  orderNumber: string;
  buyerUserId: string;
  totalAmount: string;
  currencyCode: string;
  billingSnapshot: Record<string, unknown>;
  orderSnapshot: {
    items?: Array<{
      skuId: string;
      quantity: number;
      unitPriceAmount: string;
      lineTotalAmount: string;
      productSnapshot?: Record<string, unknown>;
    }>;
    subtotalAmount?: string;
    discountAmount?: string;
    shippingAmount?: string;
    taxAmount?: string;
    totalAmount?: string;
  };
  issuedAt: Date | string;
}

export interface RenderedDocument {
  buffer: Buffer;
  contentType: string;
  filename: string;
}

export abstract class InvoiceRenderer {
  abstract render(input: InvoiceRenderInput): Promise<RenderedDocument>;
}

export const INVOICE_RENDERER = Symbol('INVOICE_RENDERER');

@Injectable()
export class DefaultInvoiceRenderer implements InvoiceRenderer {
  async render(input: InvoiceRenderInput): Promise<RenderedDocument> {
    const lines = (input.orderSnapshot.items ?? [])
      .map(
        (item, index) =>
          `  ${index + 1}. SKU: ${item.skuId} | SL: ${item.quantity} | Đơn giá: ${item.unitPriceAmount} ${input.currencyCode} | Thành tiền: ${item.lineTotalAmount} ${input.currencyCode}`,
      )
      .join('\n');

    const documentContent = `================================================================================
                    NEXUS E-COMMERCE - HOÁ ĐƠN BÁN HÀNG
================================================================================
Số hoá đơn (Invoice Number): ${input.invoiceNumber}
Mã hoá đơn nội bộ: ${input.invoiceId}
Mã đơn hàng (Order): ${input.orderNumber} (ID: ${input.orderId})
Khách hàng (Buyer ID): ${input.buyerUserId}
Ngày phát hành: ${new Date(input.issuedAt).toISOString()}

THÔNG TIN THANH TOÁN (Billing Snapshot):
${JSON.stringify(input.billingSnapshot, null, 2)}

CHI TIẾT ĐƠN HÀNG:
${lines || '  (Không có mục sản phẩm)'}

--------------------------------------------------------------------------------
Tạm tính (Subtotal):      ${input.orderSnapshot.subtotalAmount ?? input.totalAmount} ${input.currencyCode}
Giảm giá (Discount):      ${input.orderSnapshot.discountAmount ?? '0'} ${input.currencyCode}
Phí vận chuyển (Shipping):${input.orderSnapshot.shippingAmount ?? '0'} ${input.currencyCode}
Thuế (Tax):               ${input.orderSnapshot.taxAmount ?? '0'} ${input.currencyCode}
TỔNG CỘNG THANH TOÁN:     ${input.totalAmount} ${input.currencyCode}
================================================================================
            Cảm ơn quý khách đã mua sắm tại Nexus E-Commerce!
`;

    const buffer = Buffer.from(documentContent, 'utf-8');
    const filename = `${input.invoiceNumber}.txt`;

    return {
      buffer,
      contentType: 'text/plain; charset=utf-8',
      filename,
    };
  }
}
