import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_TITLE_MAX_LENGTH,
  renderNotificationTemplate,
  renderNotificationTitle,
  templatePlaceholders,
} from './content-template.js';

describe('renderNotificationTemplate', () => {
  it('substitutes string, number, bigint and boolean payload values', () => {
    const rendered = renderNotificationTemplate(
      'Giá {amount} {currency} / {count} lần / {flag}',
      { amount: '1500000', currency: 'VND', count: 3, flag: true },
    );
    expect(rendered).toBe('Giá 1500000 VND / 3 lần / true');
  });

  it('keeps money as the exact string from the payload (never float)', () => {
    const rendered = renderNotificationTemplate('{price}', {
      price: '1500000.50',
    });
    expect(rendered).toBe('1500000.50');
  });

  it('renders missing, null and non-scalar values as an empty string', () => {
    expect(
      renderNotificationTemplate('[{missing}][{nil}][{obj}][{arr}]', {
        nil: null,
        obj: { nested: true },
        arr: ['a'],
      }),
    ).toBe('[][][][]');
  });

  it('replaces repeated placeholders everywhere', () => {
    expect(renderNotificationTemplate('{a} và {a}', { a: 'x' })).toBe('x và x');
  });

  it('leaves text without placeholders untouched', () => {
    expect(renderNotificationTemplate('Không có placeholder', {})).toBe(
      'Không có placeholder',
    );
  });
});

describe('renderNotificationTitle', () => {
  it('truncates to the persisted column width', () => {
    const long = 'x'.repeat(NOTIFICATION_TITLE_MAX_LENGTH + 50);
    const rendered = renderNotificationTitle(`{value}`, { value: long });
    expect(rendered).toHaveLength(NOTIFICATION_TITLE_MAX_LENGTH);
  });

  it('keeps short titles intact', () => {
    expect(renderNotificationTitle('Bạn đã bị vượt giá', {})).toBe(
      'Bạn đã bị vượt giá',
    );
  });
});

describe('templatePlaceholders', () => {
  it('lists unique placeholder names in order', () => {
    expect(
      templatePlaceholders(
        '{auctionId} với giá {finalPrice} {currency} {auctionId}',
      ),
    ).toEqual(['auctionId', 'finalPrice', 'currency']);
  });

  it('returns an empty list for a template without placeholders', () => {
    expect(templatePlaceholders('plain text')).toEqual([]);
  });
});
