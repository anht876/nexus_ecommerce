export interface ShippingQuoteInput {
  address: Record<string, unknown>;
  parcel: Record<string, unknown>;
}

export interface CarrierQuoteOption {
  carrier: string;
  serviceType: string;
  shippingFee: number;
  currencyCode: string;
  estimatedDeliveryDays: number;
  itemCount: number;
}

export interface ShipmentCreateInput extends ShippingQuoteInput {
  orderId: string;
  warehouseCode: string;
  serviceType: string;
  shippingFee: number;
  idempotencyKey: string;
}

export interface ShipmentCreateResult {
  providerReference: string;
  trackingNumber: string;
}

export interface CarrierStatusInput {
  externalStatus: string;
}

export interface CarrierStatusResult {
  internalStatus: string;
}

export interface CarrierAdapter {
  readonly carrier: string;
  quote(input: ShippingQuoteInput): Promise<CarrierQuoteOption>;
  createShipment(input: ShipmentCreateInput): Promise<ShipmentCreateResult>;
  normalizeStatus(input: CarrierStatusInput): CarrierStatusResult;
}

export class CarrierUnavailableError extends Error {
  constructor(message = 'Carrier is unavailable.') {
    super(message);
    this.name = 'CarrierUnavailableError';
  }
}

export class CarrierCircuitOpenError extends CarrierUnavailableError {
  constructor(carrier: string) {
    super(`Circuit is open for carrier ${carrier}.`);
    this.name = 'CarrierCircuitOpenError';
  }
}
