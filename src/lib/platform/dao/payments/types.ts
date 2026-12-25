import type {
  BillingMode,
  PaymentEnvironment,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
} from '@/generated/prisma';
import type { PaginationInput, SortOptions } from '@/types/common/pagination';

export interface PlatformPlanPriceCreateInput {
  planId: string;
  marketId: string;
  billingMode: BillingMode;
  unitAmount: number;
  currencyCode: string;
  providerPlanRefs?: Prisma.InputJsonValue;
  isActive?: boolean;
}

export interface PlatformPlanPriceUpdateInput {
  isActive?: boolean;
  providerPlanRefs?: Prisma.InputJsonValue;
}

export interface PlatformPlanPriceListOptions {
  pagination?: PaginationInput;
  sort?: SortOptions;
  filters?: { isActive?: boolean; currencyCode?: string; marketId?: string };
}

export interface PlatformSubscriptionCreateInput {
  projectId: string;
  platformUserId: string;
  platformPlanPriceId?: string;
  platformOfferingPriceId?: string;
  quantity?: number;
  discountId?: string | null;
  discountAmount?: number;
  provider: PaymentProvider;
  environment: PaymentEnvironment;
  providerSubscriptionId?: string | null;
  status?: SubscriptionStatus;
}

export interface PlatformSubscriptionListOptions {
  pagination?: PaginationInput;
  sort?: SortOptions;
  filters?: { provider?: PaymentProvider; projectId?: string };
}

export interface PlatformOrderCreateInput {
  projectId: string;
  platformUserId: string;
  platformOfferingPriceId: string;
  quantity?: number;
  discountId?: string | null;
  discountAmount?: number;
  unitAmount: number;
  amount: number;
  currencyCode: string;
  provider: PaymentProvider;
  environment: PaymentEnvironment;
  providerOrderId?: string | null;
  providerPaymentId?: string | null;
  status?: PaymentStatus;
  failureReason?: string | null;
  paidAt?: Date | null;
}

export interface PlatformOrderListOptions {
  pagination?: PaginationInput;
  sort?: SortOptions;
  filters?: { provider?: PaymentProvider; projectId?: string };
}

export interface PlatformPaymentListOptions {
  pagination?: PaginationInput;
  sort?: SortOptions;
  filters?: { provider?: PaymentProvider; projectId?: string };
}

export interface PlatformOfferingCreateInput {
  key: string;
  name: string;
  unitLabel?: string | null;
  minQuantity?: number;
  maxQuantity: number;
  quantityStep?: number;
  quickPicks?: number[];
  isActive?: boolean;
}

export interface PlatformOfferingPriceCreateInput {
  offeringId: string;
  marketId: string;
  priceType: 'one_time' | 'recurring';
  billingMode?: BillingMode | null;
  unitAmount: number;
  currencyCode: string;
  providerPlanRefs?: Prisma.InputJsonValue;
  isActive?: boolean;
}
