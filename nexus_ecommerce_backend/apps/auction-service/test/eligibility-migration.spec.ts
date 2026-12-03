import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { AddAuctionEligibilityProjection1710000002000 } from '../src/database/migrations/1710000002000-AddAuctionEligibilityProjection.js';

describe('AddAuctionEligibilityProjection migration', () => {
  it('creates the user projection, penalty projection, and lookup index', async () => {
    const statements: string[] = [];
    const runner = {
      query: vi.fn(async (sql: string) => statements.push(sql)),
    } as unknown as QueryRunner;
    await new AddAuctionEligibilityProjection1710000002000().up(runner);
    const sql = statements.join('\n');
    expect(sql).toContain('CREATE TABLE auction_eligibility_projection');
    expect(sql).toContain('CREATE TABLE auction_eligibility_penalties');
    expect(sql).toContain('CREATE TABLE auction_eligibility_policy');
    expect(sql).toContain('last_account_event_at');
    expect(sql).toContain('last_reputation_event_at');
    expect(sql).toContain('idx_auction_eligibility_penalties_user');
  });

  it('drops its tables in dependency order', async () => {
    const statements: string[] = [];
    const runner = {
      query: vi.fn(async (sql: string) => statements.push(sql)),
    } as unknown as QueryRunner;
    await new AddAuctionEligibilityProjection1710000002000().down(runner);
    expect(statements).toEqual([
      'DROP TABLE IF EXISTS auction_eligibility_penalties',
      'DROP TABLE IF EXISTS auction_eligibility_policy',
      'DROP TABLE IF EXISTS auction_eligibility_projection',
    ]);
  });
});
