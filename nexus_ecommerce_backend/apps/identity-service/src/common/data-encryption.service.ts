import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from 'node:crypto';

@Injectable()
export class DataEncryptionService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const encoded = config.get<string>('DATA_ENCRYPTION_KEY') || '';
    const decoded = Buffer.from(encoded, 'base64');
    if (decoded.length !== 32) {
      throw new Error(
        'DATA_ENCRYPTION_KEY must be a base64-encoded 32-byte key. See .env.example.',
      );
    }
    this.key = decoded;
  }

  encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(value, 'utf8'),
      cipher.final(),
    ]);
    return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${ciphertext.toString('base64')}`;
  }

  decrypt(value: string): string {
    try {
      const [ivText, tagText, ciphertextText] = value.split('.');
      if (!ivText || !tagText || ciphertextText === undefined)
        throw new Error('Malformed encrypted value');
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.key,
        Buffer.from(ivText, 'base64'),
      );
      decipher.setAuthTag(Buffer.from(tagText, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertextText, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new InternalServerErrorException({
        code: 'IDENTITY_DECRYPTION_FAILED',
        message:
          'Cannot decrypt protected identity data. Check DATA_ENCRYPTION_KEY.',
      });
    }
  }

  hashIdentity(value: string): string {
    return createHmac('sha256', this.key)
      .update(value.trim().toUpperCase())
      .digest('hex');
  }

  hashOpaqueToken(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
