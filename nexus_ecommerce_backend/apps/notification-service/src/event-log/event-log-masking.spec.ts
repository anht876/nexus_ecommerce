import { describe, expect, it } from 'vitest';
import {
  isEventLogSensitiveField,
  maskEventLogMessage,
} from './event-log-masking.js';

describe('isEventLogSensitiveField', () => {
  it('matches the shared forbidden patterns (tokens, passwords, cards)', () => {
    expect(isEventLogSensitiveField('password')).toBe(true);
    expect(isEventLogSensitiveField('accessToken')).toBe(true);
    expect(isEventLogSensitiveField('cardNumber')).toBe(true);
    expect(isEventLogSensitiveField('privateKey')).toBe(true);
  });

  it('matches the extended log-policy patterns (PII)', () => {
    expect(isEventLogSensitiveField('email')).toBe(true);
    expect(isEventLogSensitiveField('recipientEmail')).toBe(true);
    expect(isEventLogSensitiveField('phoneNumber')).toBe(true);
    expect(isEventLogSensitiveField('mobile')).toBe(true);
    expect(isEventLogSensitiveField('shippingAddress')).toBe(true);
    expect(isEventLogSensitiveField('dateOfBirth')).toBe(true);
    expect(isEventLogSensitiveField('dob')).toBe(true);
    expect(isEventLogSensitiveField('identityNumber')).toBe(true);
    expect(isEventLogSensitiveField('nationalId')).toBe(true);
    expect(isEventLogSensitiveField('authorization')).toBe(true);
  });

  it('does not match regular business fields', () => {
    expect(isEventLogSensitiveField('orderId')).toBe(false);
    expect(isEventLogSensitiveField('amount')).toBe(false);
    expect(isEventLogSensitiveField('eventType')).toBe(false);
    expect(isEventLogSensitiveField('producer')).toBe(false);
  });

  it('matches common spelling variants of every masked category', () => {
    const variants: Record<string, string[]> = {
      email: [
        'email',
        'Email',
        'userEmail',
        'user_email',
        'emailAddress',
        'email_address',
      ],
      phone: [
        'phone',
        'Phone',
        'phoneNumber',
        'phone_number',
        'mobile',
        'mobileNumber',
      ],
      address: [
        'address',
        'Address',
        'shippingAddress',
        'shipping_address',
        'home_address',
      ],
      dob: [
        'dateOfBirth',
        'date_of_birth',
        'birthDate',
        'birth_date',
        'dob',
        'DOB',
      ],
      idNumber: [
        'identityNumber',
        'identity_number',
        'idNumber',
        'id_number',
        'nationalId',
        'national_id',
        'identityNumberCiphertext',
      ],
      tokenPassword: [
        'password',
        'passwordHash',
        'password_hash',
        'accessToken',
        'access_token',
        'refreshToken',
        'resetToken',
        'privateKey',
        'cardNumber',
        'cvv',
      ],
      authorization: ['authorization', 'Authorization', 'authorizationHeader'],
    };
    for (const fields of Object.values(variants)) {
      for (const field of fields) {
        expect(isEventLogSensitiveField(field), field).toBe(true);
      }
    }
  });

  it('masks every variant end-to-end in a stored message', () => {
    const masked = maskEventLogMessage({
      payload: {
        user_email: 'a@b.c',
        phone_number: '090111',
        shipping_address: 'somewhere',
        date_of_birth: '1990-01-01',
        id_number: '079123456789',
        access_token: 'tok',
        password: 'pw',
        Authorization: 'Bearer xyz',
        orderId: 'ORD-KEEP',
      },
    });
    const payload = masked.payload;
    expect(payload.orderId).toBe('ORD-KEEP');
    for (const key of Object.keys(payload)) {
      if (key !== 'orderId') {
        expect(payload[key as keyof typeof payload], key).toBe('[REDACTED]');
      }
    }
  });
});

describe('maskEventLogMessage', () => {
  it('masks sensitive values at any depth, including inside arrays', () => {
    const input = {
      eventId: 'e-1',
      payload: {
        orderId: 'ORD-1',
        amount: '1500000',
        buyer: {
          email: 'buyer@example.com',
          phoneNumber: '0901234567',
          // Field name matches /address/i: masked as a whole, whatever the
          // value type is.
          shippingAddress: { street: '12 Le Loi, Q1', city: 'HCMC' },
          contacts: [
            { name: 'guardian', email: 'g@example.com' },
            { name: 'friend', mobile: '091222333' },
          ],
        },
        accessToken: 'jwt-value',
      },
    };
    const masked = maskEventLogMessage(input);
    expect(masked.eventId).toBe('e-1');
    expect(masked.payload.orderId).toBe('ORD-1');
    expect(masked.payload.amount).toBe('1500000');
    expect(masked.payload.buyer.email).toBe('[REDACTED]');
    expect(masked.payload.buyer.phoneNumber).toBe('[REDACTED]');
    expect(masked.payload.buyer.shippingAddress).toBe('[REDACTED]');
    expect(masked.payload.buyer.contacts[0].name).toBe('guardian');
    expect(masked.payload.buyer.contacts[0].email).toBe('[REDACTED]');
    expect(masked.payload.buyer.contacts[1].mobile).toBe('[REDACTED]');
    expect(masked.payload.accessToken).toBe('[REDACTED]');
  });

  it('never mutates the input object', () => {
    const input = { payload: { email: 'a@b.c' } };
    maskEventLogMessage(input);
    expect(input.payload.email).toBe('a@b.c');
  });

  it('passes through primitives and null', () => {
    expect(maskEventLogMessage(null)).toBeNull();
    expect(maskEventLogMessage('text')).toBe('text');
    expect(maskEventLogMessage(42)).toBe(42);
  });

  it('supports a custom mask value', () => {
    const masked = maskEventLogMessage({ email: 'a@b.c' }, '***');
    expect(masked.email).toBe('***');
  });
});
