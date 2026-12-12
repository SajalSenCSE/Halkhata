import type { CustomerRecord } from './repositories/customer.repository';

export function customerView(c: CustomerRecord) {
  return {
    id: c._id.toString(),
    displayName: c.displayName,
    phone: c.phone ?? null,
    email: c.email ?? null,
    address: c.address ?? null,
    note: c.note ?? null,
    status: c.status,
    creditLimit: c.creditLimit,
    balance: c.balance,
    hasAccount: Boolean(c.userId),
    idDoc: c.idDoc ? { type: c.idDoc.type, last4: c.idDoc.last4 } : null,
    lastInvoiceAt: c.lastInvoiceAt ?? null,
    lastPaymentAt: c.lastPaymentAt ?? null,
    createdAt: c.createdAt ?? null,
  };
}
