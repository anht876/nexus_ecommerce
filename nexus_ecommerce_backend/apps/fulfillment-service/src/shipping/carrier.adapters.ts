import {
  CarrierAdapter,
  CarrierStatusInput,
  CarrierStatusResult,
  ShipmentCreateInput,
  ShipmentCreateResult,
  ShippingQuoteInput,
  CarrierQuoteOption,
} from './carrier.adapter.js';

const statusMap: Record<string, string> = {
  PENDING: 'PENDING',
  READY: 'READY_FOR_PICKUP',
  READY_FOR_PICKUP: 'READY_FOR_PICKUP',
  PICKED_UP: 'PICKED_UP',
  PICKED: 'PICKED_UP',
  IN_TRANSIT: 'IN_TRANSIT',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  FAILED: 'FAILED',
  RETURNED: 'RETURNED',
  CANCELLED: 'CANCELLED',
};

abstract class ConfiguredCarrierAdapter implements CarrierAdapter {
  abstract readonly carrier: string;

  async quote(input: ShippingQuoteInput): Promise<CarrierQuoteOption> {
    const parcel = input.parcel;
    const weightGrams = this.numberValue(parcel.weightGrams, 0);
    const itemCount = Math.max(1, this.numberValue(parcel.itemCount, 1));
    const city = String(input.address.city ?? '').toLowerCase();
    const sameCity =
      city.includes('hồ chí minh') ||
      city.includes('ho chi minh') ||
      city.includes('hcm');
    const baseFee = sameCity ? 30000 : 45000;
    const weightFee =
      Math.max(0, Math.ceil(Math.max(0, weightGrams - 1000) / 5000)) * 5000;
    return {
      carrier: this.carrier,
      serviceType: 'STANDARD',
      shippingFee: baseFee + weightFee,
      currencyCode: 'VND',
      estimatedDeliveryDays: sameCity ? 2 : 4,
      itemCount,
    };
  }

  async createShipment(
    input: ShipmentCreateInput,
  ): Promise<ShipmentCreateResult> {
    return {
      providerReference: `${this.carrier}-${input.idempotencyKey}`,
      trackingNumber: `${this.carrier}-${input.orderId}`,
    };
  }

  normalizeStatus(input: CarrierStatusInput): CarrierStatusResult {
    const externalStatus = input.externalStatus
      .trim()
      .toUpperCase()
      .replace(/[ -]+/g, '_');
    return { internalStatus: statusMap[externalStatus] ?? 'PENDING' };
  }

  private numberValue(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }
}

export class GhnCarrierAdapter extends ConfiguredCarrierAdapter {
  readonly carrier = 'GHN';
}

export class GhtkCarrierAdapter extends ConfiguredCarrierAdapter {
  readonly carrier = 'GHTK';
}
