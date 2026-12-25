/** Where the platform's own provider accounts are based (Arkimidi Labs LLP). */
export const PLATFORM_RECEIVER_COUNTRY = 'IN';
/** Shown to buyers of platform plans and credits inside modal checkouts. */
export const PLATFORM_MERCHANT_NAME = 'Folio';
export const CREDIT_QUICK_PICKS = [100, 250, 500, 1000] as const;
export const MIN_CREDITS = 100;
export const MAX_CREDITS = 100000;
/** Only providers that need a fixed term use this (Razorpay). */
export const SUBSCRIPTION_TOTAL_CYCLES = { monthly: 12, yearly: 3 } as const;
