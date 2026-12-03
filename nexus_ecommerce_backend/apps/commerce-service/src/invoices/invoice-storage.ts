import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface StorageResult {
  storageReference: string;
}

export abstract class InvoiceStorage {
  abstract store(filename: string, content: Buffer): Promise<StorageResult>;
  abstract getSignedDownloadUrl(
    invoiceId: string,
    expiresInSeconds?: number,
  ): string;
  abstract verifySignedToken(
    invoiceId: string,
    expires: number,
    signature: string,
  ): boolean;
  abstract read(storageReference: string): Promise<Buffer | null>;
}

export const INVOICE_STORAGE = Symbol('INVOICE_STORAGE');

@Injectable()
export class LocalInvoiceStorage implements InvoiceStorage {
  private readonly storageDir: string;
  private readonly signingSecret: string;
  private readonly publicBaseUrl: string;

  constructor(private readonly config: ConfigService) {
    const rootDir = process.cwd();
    this.storageDir = path.join(rootDir, 'storage', 'invoices');
    this.signingSecret =
      this.config.get<string>('INVOICE_SIGNING_SECRET') ??
      this.config.get<string>('JWT_SECRET') ??
      'nexus-invoice-signing-fallback-secret-at-least-32-chars';
    this.publicBaseUrl =
      this.config.get<string>('COMMERCE_PUBLIC_URL') ??
      `http://localhost:${this.config.get<string>('COMMERCE_PORT') ?? '3102'}`;

    if (!fs.existsSync(this.storageDir)) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }
  }

  async store(filename: string, content: Buffer): Promise<StorageResult> {
    const now = new Date();
    const yearMonth = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const targetDir = path.join(this.storageDir, yearMonth);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const safeFilename = path.basename(filename);
    const filePath = path.join(targetDir, safeFilename);
    await fs.promises.writeFile(filePath, content);

    const storageReference = `invoices://${yearMonth}/${safeFilename}`;
    return { storageReference };
  }

  getSignedDownloadUrl(invoiceId: string, expiresInSeconds = 900): string {
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const signature = this.generateSignature(invoiceId, expires);
    return `${this.publicBaseUrl}/invoices/${invoiceId}/download?expires=${expires}&signature=${signature}`;
  }

  verifySignedToken(
    invoiceId: string,
    expires: number,
    signature: string,
  ): boolean {
    if (!signature || !expires || Number.isNaN(expires)) return false;
    const now = Math.floor(Date.now() / 1000);
    if (now > expires) return false;

    const expectedSignature = this.generateSignature(invoiceId, expires);
    if (signature.length !== expectedSignature.length) return false;
    return timingSafeEqual(
      Buffer.from(signature, 'hex'),
      Buffer.from(expectedSignature, 'hex'),
    );
  }

  async read(storageReference: string): Promise<Buffer | null> {
    const match = storageReference.match(/^invoices:\/\/([^/]+\/[^/]+)\/(.+)$/);
    if (!match) return null;
    const [, yearMonth, filename] = match;
    const filePath = path.join(this.storageDir, yearMonth, filename);
    if (!fs.existsSync(filePath)) return null;
    return fs.promises.readFile(filePath);
  }

  private generateSignature(invoiceId: string, expires: number): string {
    return createHmac('sha256', this.signingSecret)
      .update(`${invoiceId}:${expires}`)
      .digest('hex');
  }
}
