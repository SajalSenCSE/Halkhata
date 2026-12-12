import { Types } from 'mongoose';
import { formatQty } from '@halkhata/shared';
import type { Invoice, InvoiceItem } from './schemas/invoice.schema';
import type { InvoiceRevision } from './schemas/invoice-revision.schema';
import type { LedgerEntry } from './schemas/ledger-entry.schema';
import type { Payment } from './schemas/payment.schema';

/** API response shapes. Money is integer poisha; quantities are decimal strings. */
type WithId<T> = T & { _id: Types.ObjectId; createdAt?: Date };

export function itemView(item: InvoiceItem) {
  return {
    id: item._id?.toString(),
    productId: item.productId?.toString() ?? null,
    name: item.name,
    unit: item.unit,
    qty: formatQty(item.qtyMilli),
    unitPrice: item.unitPrice,
    discount: item.discount ?? 0,
    lineTotal: item.lineTotal,
  };
}

export function invoiceView(inv: WithId<Invoice>) {
  return {
    id: inv._id.toString(),
    number: inv.number,
    kind: inv.kind,
    customerId: inv.shopCustomerId.toString(),
    customer: inv.customerSnapshot,
    issuedAt: inv.issuedAt,
    status: inv.status,
    revision: inv.revision,
    items: (inv.items ?? []).map(itemView),
    subtotal: inv.subtotal,
    discount: inv.discount ?? 0,
    total: inv.total,
    paidAmount: inv.paidAmount,
    dueAmount: inv.dueAmount,
    paymentStatus: inv.paymentStatus,
    note: inv.note ?? null,
    editedAt: inv.editedAt ?? null,
    voidedAt: inv.voidedAt ?? null,
    voidReason: inv.voidReason ?? null,
  };
}

export function revisionView(rev: WithId<InvoiceRevision>) {
  return {
    revision: rev.revision,
    items: rev.items.map(itemView),
    subtotal: rev.subtotal,
    discount: rev.discount,
    total: rev.total,
    note: rev.note ?? null,
    replacedAt: rev.replacedAt,
    editReason: rev.editReason ?? null,
  };
}

export function paymentView(p: WithId<Payment>) {
  return {
    id: p._id.toString(),
    receiptNo: p.receiptNo,
    customerId: p.shopCustomerId.toString(),
    amount: p.amount,
    method: p.method,
    status: p.status,
    reference: p.reference ?? null,
    note: p.note ?? null,
    allocations: p.allocations.map((a) => ({
      invoiceId: a.invoiceId.toString(),
      number: a.number,
      amount: a.amount,
    })),
    unallocated: p.unallocated,
    receivedAt: p.receivedAt,
    voidedAt: p.voidedAt ?? null,
    voidReason: p.voidReason ?? null,
  };
}

export function ledgerEntryView(e: WithId<LedgerEntry>) {
  return {
    id: e._id.toString(),
    seq: e.seq,
    type: e.type,
    amount: e.amount,
    balanceAfter: e.balanceAfter,
    refType: e.refType,
    refId: e.refId.toString(),
    memo: e.memo ?? null,
    createdAt: e.createdAt,
  };
}
