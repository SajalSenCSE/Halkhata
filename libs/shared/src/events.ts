/**
 * Events exchanged between services over RabbitMQ (topic exchange `halkhata.events`).
 * The routing key is the event type, e.g. "shop.invoice.created".
 * Consumers must be idempotent: a message can arrive more than once (use `id`).
 */
export const EVENTS_EXCHANGE = 'halkhata.events';

export interface EventEnvelope<T = Record<string, unknown>> {
  /** Unique per event (the outbox record id). */
  id: string;
  type: string;
  source: 'gateway' | 'shop-service' | 'customer-service' | 'admin-service';
  occurredAt: string;
  shopId?: string;
  data: T;
}

/** gateway → a person registered and verified a phone/email. Shops link their customer records. */
export interface UserRegisteredData {
  userId: string;
  verifiedPhone: string | null;
  verifiedEmail: string | null;
}
export const USER_REGISTERED = 'gateway.user.registered';
export const USER_KYC_SUBMITTED = 'gateway.user.kyc_submitted';

/** shop-service events (customer notifications, reports, analytics consume these). */
export const SHOP_EVENTS = {
  shopCreated: 'shop.shop.created',
  customerCreated: 'shop.customer.created',
  invoiceCreated: 'shop.invoice.created',
  invoiceEdited: 'shop.invoice.edited',
  invoiceVoided: 'shop.invoice.voided',
  paymentRecorded: 'shop.payment.recorded',
  paymentVoided: 'shop.payment.voided',
  ledgerAdjusted: 'shop.ledger.adjusted',
} as const;
export type ShopEventType = (typeof SHOP_EVENTS)[keyof typeof SHOP_EVENTS];
