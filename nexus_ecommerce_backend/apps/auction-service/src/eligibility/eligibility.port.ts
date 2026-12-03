export type EligibilityAction = 'AUCTION.CREATE' | 'AUCTION.BID';

export interface EligibilityPort {
  assertEligible(userId: string, action: EligibilityAction): Promise<void>;
}

export const ELIGIBILITY_PORT = Symbol('ELIGIBILITY_PORT');
