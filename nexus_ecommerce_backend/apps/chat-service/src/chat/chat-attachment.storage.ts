import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { ConfigService } from '@nestjs/config';
import type { ChatAttachmentRecord } from '../database/entities/chat-message.entity.js';

export interface UploadedChatFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 5;

const MIME_BY_EXTENSION: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx':
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
};

@Injectable()
export class ChatAttachmentStorage {
  private readonly storageRoot: string;

  constructor(private readonly config: ConfigService) {
    this.storageRoot = resolve(
      process.cwd(),
      this.config.get<string>('CHAT_ATTACHMENT_STORAGE_DIR') ||
        './storage/chat-attachments',
    );
  }

  async store(files: UploadedChatFile[]): Promise<ChatAttachmentRecord[]> {
    if (
      !Array.isArray(files) ||
      files.length === 0 ||
      files.length > MAX_FILES
    ) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENT_COUNT_INVALID',
        message: `Attach between 1 and ${MAX_FILES} files to a message.`,
      });
    }
    if (
      files.some((file) => !Number.isSafeInteger(file?.size) || file.size <= 0)
    ) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENT_INVALID',
        message: 'Each uploaded file must have a valid, non-zero size.',
      });
    }
    const totalBytes = files.reduce((total, file) => total + file.size, 0);
    if (!Number.isSafeInteger(totalBytes) || totalBytes > MAX_TOTAL_BYTES) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENTS_TOTAL_TOO_LARGE',
        message: `Combined attachments must not exceed ${MAX_TOTAL_BYTES} bytes.`,
      });
    }

    const stored: ChatAttachmentRecord[] = [];
    try {
      for (const file of files) stored.push(await this.storeOne(file));
      return stored;
    } catch (error) {
      await this.remove(stored);
      throw error;
    }
  }

  async read(storageKey: string): Promise<Buffer> {
    const filePath = this.resolveStoragePath(storageKey);
    try {
      return await readFile(filePath);
    } catch {
      throw new NotFoundException({
        code: 'CHAT_ATTACHMENT_NOT_FOUND',
        message: 'The requested chat attachment is not available.',
      });
    }
  }

  async remove(records: ChatAttachmentRecord[]): Promise<void> {
    await Promise.all(
      records.map(async (record) => {
        try {
          await unlink(this.resolveStoragePath(record.storageKey));
        } catch {
          // Cleanup must be best-effort; never turn a successful message operation into a 500.
        }
      }),
    );
  }

  private async storeOne(
    file: UploadedChatFile,
  ): Promise<ChatAttachmentRecord> {
    if (
      !Buffer.isBuffer(file.buffer) ||
      file.size !== file.buffer.length ||
      file.size <= 0
    ) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENT_INVALID',
        message: 'The uploaded file is empty or invalid.',
      });
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENT_TOO_LARGE',
        message: `Each attachment must not exceed ${MAX_FILE_BYTES} bytes.`,
      });
    }

    const safeOriginalName = this.safeOriginalName(file.originalname);
    const extension = extname(safeOriginalName).toLowerCase();
    const expectedMime = MIME_BY_EXTENSION[extension];
    const detectedMime = this.detectMimeType(file.buffer, extension);
    if (!expectedMime || !detectedMime || expectedMime !== detectedMime) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENT_TYPE_NOT_ALLOWED',
        message:
          'Supported attachments: JPEG, PNG, GIF, WebP, AVIF, PDF, DOCX, XLSX, PPTX, TXT and CSV.',
      });
    }

    const id = randomUUID();
    const storageKey = `${id}${extension}`;
    await mkdir(this.storageRoot, { recursive: true, mode: 0o700 });
    await writeFile(this.resolveStoragePath(storageKey), file.buffer, {
      flag: 'wx',
      mode: 0o600,
    });

    return {
      id,
      originalName: safeOriginalName,
      storageKey,
      mimeType: detectedMime,
      sizeBytes: file.size,
      checksum: createHash('sha256').update(file.buffer).digest('hex'),
      isImage: detectedMime.startsWith('image/'),
      createdAt: new Date().toISOString(),
    };
  }

  private detectMimeType(buffer: Buffer, extension: string): string | null {
    if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
      return 'image/jpeg';
    if (
      buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    )
      return 'image/png';
    if (
      buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a'
    )
      return 'image/gif';
    if (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    )
      return 'image/webp';
    if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
      const brand = buffer.subarray(8, 12).toString('ascii');
      if (brand === 'avif' || brand === 'avis') return 'image/avif';
    }
    if (buffer.subarray(0, 5).toString('ascii') === '%PDF-')
      return 'application/pdf';
    if (buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
      if (extension === '.docx') return MIME_BY_EXTENSION['.docx'];
      if (extension === '.xlsx') return MIME_BY_EXTENSION['.xlsx'];
      if (extension === '.pptx') return MIME_BY_EXTENSION['.pptx'];
    }
    if (extension === '.txt' || extension === '.csv') {
      if (buffer.includes(0)) return null;
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        return MIME_BY_EXTENSION[extension];
      } catch {
        return null;
      }
    }
    return null;
  }

  private safeOriginalName(value: string): string {
    const raw = (value || 'attachment')
      .normalize('NFKC')
      .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
      .replace(/[<>:"|?*]/g, '_')
      .trim();
    const rawExtension = extname(raw);
    const extension = rawExtension.slice(0, 12);
    const rawStem = raw.slice(0, raw.length - rawExtension.length);
    const stem = rawStem.replace(/[. ]+$/g, '').slice(0, 160) || 'attachment';
    return `${stem}${extension}`;
  }

  private resolveStoragePath(storageKey: string): string {
    if (
      !/^[0-9a-f-]{36}\.(jpg|jpeg|png|gif|webp|avif|pdf|docx|xlsx|pptx|txt|csv)$/i.test(
        storageKey,
      )
    ) {
      throw new NotFoundException({
        code: 'CHAT_ATTACHMENT_NOT_FOUND',
        message: 'The requested chat attachment is not available.',
      });
    }
    const filePath = resolve(this.storageRoot, storageKey);
    if (!filePath.startsWith(`${this.storageRoot}${sep}`)) {
      throw new NotFoundException({
        code: 'CHAT_ATTACHMENT_NOT_FOUND',
        message: 'The requested chat attachment is not available.',
      });
    }
    return join(this.storageRoot, storageKey);
  }
}
