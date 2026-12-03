import { z } from 'zod';
import type {
  EventDefinition,
  RegisterEventOptions,
} from '../interfaces/event-definition.interface.js';
import type {
  CreateEnvelopeParams,
  EventEnvelope,
} from '../interfaces/event-envelope.interface.js';
import { EventEnvelopeSchema } from '../schemas/envelope.schema.js';
import { UnknownEventError } from '../errors/unknown-event.error.js';
import { UnsupportedEventVersionError } from '../errors/unsupported-version.error.js';
import {
  EventEnvelopeValidationError,
  EventPayloadValidationError,
} from '../errors/event-validation.error.js';
import { assertNoSensitiveData } from '../utils/sanitizer.util.js';
import { buildEventEnvelope } from '../utils/envelope.builder.js';
import { EventRegistryError } from '../errors/event-registry.error.js';

// Pre-seeded standard events
import { BidPlacedV1Definition } from '../schemas/events/bid-placed.event.js';
import { OutbidV1Definition } from '../schemas/events/outbid.event.js';
import { AuctionWonV1Definition } from '../schemas/events/auction-won.event.js';
import {
  AuctionFailedV1Definition,
  AuctionPaymentTimeoutV1Definition,
  AuctionSettledV1Definition,
} from '../schemas/events/auction-settlement-events.event.js';
import { OrderCreatedV1Definition } from '../schemas/events/order-created.event.js';
import { OrderPaidV1Definition } from '../schemas/events/order-paid.event.js';
import { OrderCompletedV1Definition } from '../schemas/events/order-completed.event.js';
import { UserRegisteredV1Definition } from '../schemas/events/user-registered.event.js';
import {
  ProductCreatedV1Definition,
  ProductUpdatedV1Definition,
  ProductDeletedV1Definition,
  ProductStatusChangedV1Definition,
} from '../schemas/events/product-events.event.js';
import { ShipmentCreatedV1Definition } from '../schemas/events/shipment-created.event.js';
import {
  ShipmentDeliveredV1Definition,
  ShipmentFailedV1Definition,
  ShipmentInTransitV1Definition,
  ShipmentPickedUpV1Definition,
  ShipmentReturnedV1Definition,
} from '../schemas/events/shipment-status-events.event.js';
import {
  AuctionEndedV1Definition,
  AuctionStartedV1Definition,
} from '../schemas/events/auction-lifecycle-events.event.js';
import { STUB_EVENT_DEFINITIONS } from '../schemas/events/stub-events.event.js';
import {
  AuctionCancelledV1Definition,
  AuctionCreatedV1Definition,
  AuctionScheduledV1Definition,
} from '../schemas/events/auction-crud-events.event.js';
import {
  MessageBrokerRecoveredV1Definition,
  MessageBrokerUnavailableV1Definition,
} from '../schemas/events/message-broker-health.event.js';
import {
  ReputationPenaltyAppliedV1Definition,
  ReputationScoreUpdatedV1Definition,
  TrustLevelChangedV1Definition,
  UserDeletedV1Definition,
  UserUpdatedV1Definition,
} from '../schemas/events/reputation-events.event.js';
import { SystemConfigUpdatedV1Definition } from '../schemas/events/system-config-updated.event.js';
import {
  InventoryCommitRequestedV1Definition,
  InventoryReleaseRequestedV1Definition,
} from '../schemas/events/inventory-reservation-events.event.js';

/**
 * Event Registry managing versioned event schemas across Project Nexus microservices.
 * Acts as the single source of truth for event schema contracts and validation.
 */
export class EventRegistry {
  private readonly definitions = new Map<string, EventDefinition<unknown>>();

  constructor(autoRegisterDefaults = true) {
    if (autoRegisterDefaults) {
      this.registerDefaults();
    }
  }

  /**
   * Generates internal composite key for registry storage.
   */
  private makeKey(eventType: string, eventVersion: number): string {
    return `${eventType}:v${eventVersion}`;
  }

  /**
   * Registers a versioned event definition in the registry.
   */
  public register<T>(
    definition: EventDefinition<T>,
    options: RegisterEventOptions = {},
  ): void {
    if (
      !definition.eventType ||
      !/^[A-Z][a-zA-Z0-9]+$/.test(definition.eventType)
    ) {
      throw new (class extends EventRegistryError {
        public readonly errorCode = 'INVALID_EVENT_NAME';
      })(`Invalid eventType "${definition.eventType}". Must be PascalCase.`);
    }

    if (
      !Number.isInteger(definition.eventVersion) ||
      definition.eventVersion < 1
    ) {
      throw new (class extends EventRegistryError {
        public readonly errorCode = 'INVALID_EVENT_VERSION';
      })(
        `Invalid eventVersion "${definition.eventVersion}". Must be a positive integer.`,
      );
    }

    const key = this.makeKey(definition.eventType, definition.eventVersion);

    if (this.definitions.has(key) && !options.allowOverwrite) {
      throw new (class extends EventRegistryError {
        public readonly errorCode = 'EVENT_ALREADY_REGISTERED';
      })(
        `Event "${definition.eventType}" version ${definition.eventVersion} is already registered. To overwrite, set allowOverwrite: true.`,
      );
    }

    this.definitions.set(key, definition as EventDefinition<unknown>);
  }

  /**
   * Checks whether a specific (eventType, eventVersion) is registered.
   */
  public has(eventType: string, eventVersion: number): boolean {
    return this.definitions.has(this.makeKey(eventType, eventVersion));
  }

  /**
   * Retrieves an event definition by eventType and eventVersion.
   */
  public get<T = unknown>(
    eventType: string,
    eventVersion: number,
  ): EventDefinition<T> | undefined {
    return this.definitions.get(this.makeKey(eventType, eventVersion)) as
      EventDefinition<T> | undefined;
  }

  /**
   * Returns all registered versions for a given eventType, sorted ascending.
   */
  public getSupportedVersions(eventType: string): number[] {
    const versions: number[] = [];
    const prefix = `${eventType}:v`;
    for (const key of this.definitions.keys()) {
      if (key.startsWith(prefix)) {
        const verStr = key.slice(prefix.length);
        const ver = Number.parseInt(verStr, 10);
        if (!Number.isNaN(ver)) {
          versions.push(ver);
        }
      }
    }
    return versions.sort((a, b) => a - b);
  }

  /**
   * Returns a list of all registered events with their versions and producers.
   */
  public listRegisteredEvents(): Array<{
    eventType: string;
    eventVersion: number;
    producer: string;
    description?: string;
  }> {
    return Array.from(this.definitions.values()).map((def) => ({
      eventType: def.eventType,
      eventVersion: def.eventVersion,
      producer: def.producer,
      description: def.description,
    }));
  }

  /**
   * Registers default standard SRS events into the registry.
   * Covers all 64 events of the SRS Event Message Table: finalized schemas
   * plus stub definitions (payload contract NEEDS CONFIRMATION per event).
   */
  public registerDefaults(): void {
    this.register(BidPlacedV1Definition, { allowOverwrite: true });
    this.register(OutbidV1Definition, { allowOverwrite: true });
    this.register(AuctionWonV1Definition, { allowOverwrite: true });
    this.register(AuctionFailedV1Definition, { allowOverwrite: true });
    this.register(AuctionSettledV1Definition, { allowOverwrite: true });
    this.register(AuctionPaymentTimeoutV1Definition, { allowOverwrite: true });
    this.register(OrderCreatedV1Definition, { allowOverwrite: true });
    this.register(OrderPaidV1Definition, { allowOverwrite: true });
    this.register(OrderCompletedV1Definition, { allowOverwrite: true });
    this.register(UserRegisteredV1Definition, { allowOverwrite: true });
    for (const stub of STUB_EVENT_DEFINITIONS) {
      this.register(stub, { allowOverwrite: true });
    }
    this.register(AuctionCreatedV1Definition, { allowOverwrite: true });
    this.register(AuctionScheduledV1Definition, { allowOverwrite: true });
    this.register(AuctionCancelledV1Definition, { allowOverwrite: true });
    this.register(AuctionStartedV1Definition, { allowOverwrite: true });
    this.register(AuctionEndedV1Definition, { allowOverwrite: true });
    this.register(ProductCreatedV1Definition, { allowOverwrite: true });
    this.register(ProductUpdatedV1Definition, { allowOverwrite: true });
    this.register(ProductDeletedV1Definition, { allowOverwrite: true });
    this.register(ProductStatusChangedV1Definition, { allowOverwrite: true });
    this.register(ShipmentCreatedV1Definition, { allowOverwrite: true });
    this.register(ShipmentPickedUpV1Definition, { allowOverwrite: true });
    this.register(ShipmentInTransitV1Definition, { allowOverwrite: true });
    this.register(ShipmentDeliveredV1Definition, { allowOverwrite: true });
    this.register(ShipmentFailedV1Definition, { allowOverwrite: true });
    this.register(ShipmentReturnedV1Definition, { allowOverwrite: true });
    // NEB-77: broker-health contracts finalized (previously stubs).
    this.register(MessageBrokerUnavailableV1Definition, {
      allowOverwrite: true,
    });
    this.register(MessageBrokerRecoveredV1Definition, { allowOverwrite: true });
    this.register(UserUpdatedV1Definition, { allowOverwrite: true });
    this.register(UserDeletedV1Definition, { allowOverwrite: true });
    this.register(ReputationScoreUpdatedV1Definition, { allowOverwrite: true });
    this.register(ReputationPenaltyAppliedV1Definition, {
      allowOverwrite: true,
    });
    this.register(TrustLevelChangedV1Definition, { allowOverwrite: true });
    this.register(SystemConfigUpdatedV1Definition, { allowOverwrite: true });
    this.register(InventoryReleaseRequestedV1Definition, {
      allowOverwrite: true,
    });
    this.register(InventoryCommitRequestedV1Definition, {
      allowOverwrite: true,
    });
  }

  /**
   * Clears all registered definitions (primarily for testing purposes).
   */
  public clear(): void {
    this.definitions.clear();
  }

  /**
   * Validates payload and creates a complete EventEnvelope ready for publishing.
   * Enforces strict schema check and prevents sensitive data leaks.
   */
  public createEvent<T>(params: CreateEnvelopeParams<T>): EventEnvelope<T> {
    const definition = this.get<T>(params.eventType, params.eventVersion);

    if (!definition) {
      const supportedVersions = this.getSupportedVersions(params.eventType);
      if (supportedVersions.length === 0) {
        throw new UnknownEventError(
          params.eventType,
          params.eventId,
          params.producer,
        );
      }
      throw new UnsupportedEventVersionError(
        params.eventType,
        params.eventVersion,
        supportedVersions,
        params.eventId,
      );
    }

    // Guard against sensitive fields
    assertNoSensitiveData(params.payload, params.eventType, params.eventId);

    // Apply strict schema validation on publish to avoid emitting arbitrary fields
    const schemaToValidate: z.ZodType<unknown, z.ZodTypeDef, unknown> =
      definition.schema instanceof z.ZodObject
        ? definition.schema.strict()
        : definition.schema;

    const payloadResult = schemaToValidate.safeParse(params.payload);
    if (!payloadResult.success) {
      throw new EventPayloadValidationError(
        params.eventType,
        params.eventVersion,
        payloadResult.error.issues,
        params.eventId,
      );
    }

    return buildEventEnvelope<T>({
      ...params,
      payload: payloadResult.data as T,
    });
  }

  /**
   * Parses, verifies, and resolves version for an incoming raw message received by a consumer.
   * If the eventType or version is unknown, or payload is invalid, throws a typed error suitable for DLQ routing.
   *
   * @param raw Raw message string, Buffer from RabbitMQ, or pre-parsed object.
   */
  public parseEvent<T = unknown>(
    raw: string | Buffer | Record<string, unknown> | EventEnvelope<unknown>,
  ): EventEnvelope<T> {
    let parsedJson: unknown;

    if (typeof raw === 'string') {
      try {
        parsedJson = JSON.parse(raw);
      } catch (err) {
        throw new (class extends EventRegistryError {
          public readonly errorCode = 'MALFORMED_JSON';
        })(
          `Cannot parse incoming event message as JSON: ${(err as Error).message}`,
        );
      }
    } else if (Buffer.isBuffer(raw)) {
      try {
        parsedJson = JSON.parse(raw.toString('utf8'));
      } catch (err) {
        throw new (class extends EventRegistryError {
          public readonly errorCode = 'MALFORMED_JSON';
        })(
          `Cannot parse incoming event Buffer as UTF-8 JSON: ${(err as Error).message}`,
        );
      }
    } else {
      parsedJson = raw;
    }

    // Step 1: Validate outer envelope
    const envelopeResult = EventEnvelopeSchema.safeParse(parsedJson);
    if (!envelopeResult.success) {
      throw new EventEnvelopeValidationError(
        envelopeResult.error.issues,
        parsedJson,
      );
    }

    const envelope = envelopeResult.data;

    // Step 2: Resolve schema from registry
    const definition = this.get<T>(envelope.eventType, envelope.eventVersion);

    if (!definition) {
      const supportedVersions = this.getSupportedVersions(envelope.eventType);
      if (supportedVersions.length === 0) {
        throw new UnknownEventError(
          envelope.eventType,
          envelope.eventId,
          envelope.producer,
        );
      }
      throw new UnsupportedEventVersionError(
        envelope.eventType,
        envelope.eventVersion,
        supportedVersions,
        envelope.eventId,
      );
    }

    // Step 3: Validate payload according to the resolved version schema
    // Note: On consumption, unknown fields in backward-compatible extensions are stripped safely
    const payloadResult = definition.schema.safeParse(envelope.payload);
    if (!payloadResult.success) {
      throw new EventPayloadValidationError(
        envelope.eventType,
        envelope.eventVersion,
        payloadResult.error.issues,
        envelope.eventId,
      );
    }

    return {
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      eventVersion: envelope.eventVersion,
      producer: envelope.producer,
      timestamp: envelope.timestamp,
      traceId: envelope.traceId,
      payload: payloadResult.data as T,
    };
  }
}

/**
 * Default singleton instance of EventRegistry pre-loaded with standard Project Nexus events.
 */
export const defaultEventRegistry = new EventRegistry(true);
