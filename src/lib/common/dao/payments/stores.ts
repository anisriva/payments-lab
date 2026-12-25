import type {
  PaymentEnvironment, PaymentKind, PaymentProvider, PaymentStatus, Prisma, SubscriptionStatus,
} from '@/generated/prisma';
import type { ProviderEventCreateInput } from './types';

/**
 * What the payment engine needs from storage. Platform and project keep separate tables;
 * their DAOs implement these interfaces, so the engine is written once.
 * `connectionId` exists only on project (BYOP) records and scopes every lookup to one connection.
 */
export interface OrderRecord {
  id: string;
  projectId: string;
  connectionId?: string;
  provider: PaymentProvider;
  environment: PaymentEnvironment;
  providerOrderId: string | null;
  amount: number;
  currencyCode: string;
  status: PaymentStatus;
}

export interface SubscriptionRecord {
  id: string;
  projectId: string;
  connectionId?: string;
  provider: PaymentProvider;
  environment: PaymentEnvironment;
  providerSubscriptionId: string | null;
  status: SubscriptionStatus;
  failureReason: string | null;
}

export interface OrderUpdate {
  providerOrderId?: string | null;
  providerPaymentId?: string | null;
  status?: PaymentStatus;
  failureReason?: string | null;
  paidAt?: Date | null;
  fulfilledAt?: Date | null;
}

export interface SubscriptionUpdate {
  providerSubscriptionId?: string | null;
  status?: SubscriptionStatus;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: Date | null;
  failureReason?: string | null;
}

export interface OrderStore<O extends OrderRecord = OrderRecord> {
  findById(id: string): Promise<O | null>;
  findByProviderRef(ref: string): Promise<O | null>;
  update(id: string, data: OrderUpdate): Promise<O>;
  /** Moves the row only if it is still in one of `from`; false = someone else got there first. */
  updateIfStatus(id: string, from: PaymentStatus[], data: OrderUpdate): Promise<boolean>;
}

export interface SubscriptionStore<S extends SubscriptionRecord = SubscriptionRecord> {
  findById(id: string): Promise<S | null>;
  findByProviderRef(ref: string): Promise<S | null>;
  update(id: string, data: SubscriptionUpdate): Promise<S>;
  updateIfStatus(id: string, from: SubscriptionStatus[], data: SubscriptionUpdate): Promise<boolean>;
}

/** One ledger row: money in (positive) or a refund (negative). */
export interface LedgerRow {
  id: string;
  orderId: string | null;
  subscriptionId: string | null;
  provider: PaymentProvider;
  providerPaymentId: string;
  amount: number;
  currencyCode: string;
}

export interface LedgerEntry {
  /** The order or subscription this money belongs to. */
  owner: { projectId: string; provider: PaymentProvider; environment: PaymentEnvironment } & ({ orderId: string } | { subscriptionId: string });
  kind: PaymentKind;
  providerPaymentId: string;
  amount: number;
  currencyCode: string;
  refundOfPaymentId?: string;
}

export interface LedgerStore {
  findByProviderPaymentId(ref: string): Promise<LedgerRow | null>;
  /** By payment id, or by the charge-level ref resolved after recording (refund events may name either). */
  findByProviderRef(ref: string): Promise<LedgerRow | null>;
  record(entry: LedgerEntry): Promise<void>;
  setAmount(id: string, amount: number, currencyCode: string): Promise<void>;
  setProviderChargeRef(providerPaymentId: string, chargeRef: string): Promise<void>;
  existsForSubscription(subscriptionId: string): Promise<boolean>;
  sumForOrder(orderId: string): Promise<number>;
}

export interface StoredEvent {
  id: string;
  provider: PaymentProvider;
  rawBody: string;
  headers: Prisma.JsonValue;
  processedAt: Date | null;
}

export interface EventKey { provider: PaymentProvider; providerEventId: string; connectionId?: string } // connectionId: project events only

/** Raw webhooks, stored before they are applied so they can be replayed. */
export interface EventStore {
  findById(id: string): Promise<StoredEvent | null>;
  findByKey(key: EventKey): Promise<StoredEvent | null>;
  create(data: ProviderEventCreateInput): Promise<StoredEvent>;
  markProcessed(id: string, note: string): Promise<unknown>;
  markFailed(id: string, error: string): Promise<unknown>;
  /** Stored events that mention a provider payment id. */
  listMentioning(provider: PaymentProvider, paymentRef: string): Promise<Pick<StoredEvent, 'rawBody' | 'headers'>[]>;
}

export interface DiscountStore {
  countRedemptions(discountId: string, buyerId?: string): Promise<number>;
  setProviderRefs(discountId: string, refs: Prisma.InputJsonValue): Promise<unknown>;
}
