import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ChatAttachmentStorage } from './chat-attachment.storage.js';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

let temporaryDirectories: string[] = [];

function makeStorage(directory: string) {
  return new ChatAttachmentStorage({
    get: vi.fn((key: string) =>
      key === 'CHAT_ATTACHMENT_STORAGE_DIR' ? directory : undefined,
    ),
  } as never);
}

async function createDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'nexus-chat-attachments-'));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
  temporaryDirectories = [];
});

describe('ChatAttachmentStorage', () => {
  it('stores a validated image under a random private key and reads the same bytes', async () => {
    const directory = await createDirectory();
    const storage = makeStorage(directory);
    const [stored] = await storage.store([
      {
        originalname: 'product-photo.png',
        mimetype: 'application/octet-stream',
        size: PNG_HEADER.length,
        buffer: PNG_HEADER,
      },
    ]);

    expect(stored).toMatchObject({
      originalName: 'product-photo.png',
      mimeType: 'image/png',
      sizeBytes: PNG_HEADER.length,
      isImage: true,
    });
    expect(stored.storageKey).toMatch(/^[0-9a-f-]{36}\.png$/i);
    expect(stored.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(await storage.read(stored.storageKey)).toEqual(PNG_HEADER);
    expect(await readFile(join(directory, stored.storageKey))).toEqual(
      PNG_HEADER,
    );
  });

  it('sanitizes uploaded display names without changing the allowed extension', async () => {
    const storage = makeStorage(await createDirectory());
    const [stored] = await storage.store([
      {
        originalname: `../../${'a'.repeat(240)}.png`,
        mimetype: 'image/png',
        size: PNG_HEADER.length,
        buffer: PNG_HEADER,
      },
    ]);

    expect(stored.originalName).not.toContain('/');
    expect(stored.originalName).toMatch(/\.png$/);
    expect(stored.originalName.length).toBeLessThanOrEqual(165);
  });

  it('rejects file extensions that do not match the detected content signature', async () => {
    const storage = makeStorage(await createDirectory());
    await expect(
      storage.store([
        {
          originalname: 'fake.txt',
          mimetype: 'text/plain',
          size: PNG_HEADER.length,
          buffer: PNG_HEADER,
        },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects empty, unsupported-count and over-size input before persisting files', async () => {
    const storage = makeStorage(await createDirectory());
    await expect(storage.store([])).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      storage.store(
        Array.from({ length: 6 }, () => ({
          originalname: 'image.png',
          mimetype: 'image/png',
          size: PNG_HEADER.length,
          buffer: PNG_HEADER,
        })),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      storage.store([
        {
          originalname: 'large.png',
          mimetype: 'image/png',
          size: 10 * 1024 * 1024 + 1,
          buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
        },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('removes stored files and does not expose deleted files on later reads', async () => {
    const storage = makeStorage(await createDirectory());
    const [stored] = await storage.store([
      {
        originalname: 'remove.png',
        mimetype: 'image/png',
        size: PNG_HEADER.length,
        buffer: PNG_HEADER,
      },
    ]);
    await storage.remove([stored]);
    await expect(storage.read(stored.storageKey)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
