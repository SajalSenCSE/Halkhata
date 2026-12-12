import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import { lineTotal, MoneyError, parseQty, SHOP_EVENTS, sumPoisha } from '@halkhata/shared';
import {
  currentShopId,
  currentUserId,
  DEFAULT_LIMIT,
  DomainError,
  NotFoundError,
  Page,
  toPage,
  withTransaction,
} from '@halkhata/server-core';
import { ProductRepository } from '../../catalog/repositories/product.repository';
import { CustomerRepository } from '../../customers/repositories/customer.repository';
import { OutboxRepository } from '../../events/shop-outbox';
import { IdempotencyService } from '../../platform/services/idempotency.service';
import { ShopRepository } from '../../shops/repositories/shop.repository';
import { CreateInvoiceDto, EditInvoiceDto, InvoiceItemDto, ListInvoicesQuery } from '../dto';
import { InvoiceRevisionRepository } from '../repositories/invoice-revision.repository';
import { InvoiceRepository } from '../repositories/invoice.repository';
import { InvoiceItem, InvoiceKind, paymentStatusOf } from '../schemas/invoice.schema';
import { invoiceView, revisionView } from '../views';
import { AllocationService } from './allocation.service';
import { LedgerService } from './ledger.service';
import { NumberingService } from './numbering.service';

type Line = Omit<InvoiceItem, '_id'>;

export interface InvoiceResult {
  invoice: ReturnType<typeof invoiceView>;
  customer: { id: string; balance: number };
  warnings: string[];
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly invoices: InvoiceRepository,
    private readonly revisions: InvoiceRevisionRepository,
    private readonly products: ProductRepository,
    private readonly customers: CustomerRepository,
    private readonly shops: ShopRepository,
    private readonly numbering: NumberingService,
    private readonly ledger: LedgerService,
    private readonly allocation: AllocationService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxRepository,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /** A new sale on credit (docs/ARCHITECTURE.md §12). */
  createSale(dto: CreateInvoiceDto, idempotencyKey: string | undefined): Promise<InvoiceResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return this.idempotency.execute(idempotencyKey, dto, async (session) => {
      const customer = await this.loadCustomer(session, shopId, new Types.ObjectId(dto.customerId));
      if (customer.status !== 'active') {
        throw new DomainError('CUSTOMER_INACTIVE', 'This customer is deactivated');
      }
      const { lines, subtotal, total, discount } = await this.price(session, shopId, dto.items, dto.discount);

      const settings = await this.shops.getSettings(shopId, session);
      const number = await this.numbering.next(session, shopId, 'invoiceSeq', settings?.invoicePrefix ?? 'INV');
      const invoiceId = new Types.ObjectId();

      const posted = await this.ledger.post(session, {
        shopId,
        customerId: customer._id,
        type: 'INVOICE',
        amount: total,
        refType: 'invoice',
        refId: invoiceId,
        createdBy: userId,
        memo: number,
        creditCheck: { confirmOverLimit: dto.confirmOverLimit },
        touch: 'invoice',
      });
      const paid = this.allocation.applyAdvance(posted.advanceBefore, total);

      const invoice = await this.invoices.create(session, {
        _id: invoiceId,
        shopId,
        shopCustomerId: customer._id,
        kind: 'sale',
        number,
        issuedAt: new Date(),
        customerSnapshot: { name: customer.displayName, phone: customer.phone },
        items: lines as InvoiceItem[],
        subtotal,
        discount,
        total,
        paidAmount: paid,
        dueAmount: total - paid,
        paymentStatus: paymentStatusOf(total, paid),
        fullyPaidAt: paid === total ? new Date() : undefined,
        note: dto.note,
        createdBy: userId,
        ledgerEntryId: posted.entry._id,
      });
      await this.outbox.add(session, {
        type: SHOP_EVENTS.invoiceCreated,
        shopId,
        aggregateId: invoiceId,
        payload: {
          invoiceId: invoiceId.toString(),
          number,
          customerId: customer._id.toString(),
          total,
          balanceAfter: posted.balanceAfter,
        },
      });
      return {
        invoice: invoiceView(invoice),
        customer: { id: customer._id.toString(), balance: posted.balanceAfter },
        warnings: posted.warnings,
      };
    });
  }

  /**
   * A debit without items: an opening balance from the paper book, or a manual debit
   * adjustment. Runs inside the caller's transaction.
   */
  async createDebitDocument(
    session: ClientSession,
    input: {
      shopId: Types.ObjectId;
      customerId: Types.ObjectId;
      kind: Exclude<InvoiceKind, 'sale'>;
      amount: number;
      issuedAt?: Date;
      memo: string;
      createdBy: Types.ObjectId;
    },
  ) {
    const customer = await this.loadCustomer(session, input.shopId, input.customerId);
    const prefix = input.kind === 'opening' ? 'OB' : 'ADJ';
    const number = await this.numbering.next(session, input.shopId, 'invoiceSeq', prefix);
    const docId = new Types.ObjectId();
    const posted = await this.ledger.post(session, {
      shopId: input.shopId,
      customerId: input.customerId,
      type: input.kind === 'opening' ? 'OPENING_BALANCE' : 'ADJUSTMENT_DEBIT',
      amount: input.amount,
      refType: 'invoice',
      refId: docId,
      createdBy: input.createdBy,
      memo: `${number}: ${input.memo}`.slice(0, 300),
    });
    const paid = this.allocation.applyAdvance(posted.advanceBefore, input.amount);
    const document = await this.invoices.create(session, {
      _id: docId,
      shopId: input.shopId,
      shopCustomerId: input.customerId,
      kind: input.kind,
      number,
      issuedAt: input.issuedAt ?? new Date(),
      customerSnapshot: { name: customer.displayName, phone: customer.phone },
      items: [],
      subtotal: input.amount,
      discount: 0,
      total: input.amount,
      paidAmount: paid,
      dueAmount: input.amount - paid,
      paymentStatus: paymentStatusOf(input.amount, paid),
      note: input.memo,
      createdBy: input.createdBy,
      ledgerEntryId: posted.entry._id,
    });
    return { document, posted };
  }

  /**
   * Edits a sale (D4): the previous version is saved to invoice_revisions, the ledger gets
   * only the difference, and the customer is notified "invoice edited old → new".
   */
  edit(invoiceId: Types.ObjectId, dto: EditInvoiceDto): Promise<InvoiceResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return withTransaction(this.connection, async (session) => {
      const inv = await this.invoices.findById(shopId, invoiceId, session);
      if (!inv) throw new NotFoundError('Invoice');
      if (inv.kind !== 'sale') throw new DomainError('NOT_EDITABLE', 'Only sales invoices can be edited');
      if (inv.status !== 'posted') throw new DomainError('INVOICE_VOID', 'A cancelled invoice cannot be edited');
      if (inv.revision !== dto.expectedRevision) {
        throw new DomainError(
          'INVOICE_CHANGED',
          'This invoice was changed since you opened it. Reload and try again.',
          HttpStatus.CONFLICT,
          [],
          { currentRevision: inv.revision },
        );
      }

      const { lines, subtotal, total, discount } = await this.price(session, shopId, dto.items, dto.discount);
      const now = new Date();
      await this.revisions.create(session, {
        shopId,
        invoiceId: inv._id,
        revision: inv.revision,
        items: inv.items,
        subtotal: inv.subtotal,
        discount: inv.discount,
        total: inv.total,
        note: inv.note,
        replacedAt: now,
        replacedBy: userId,
        editReason: dto.editReason,
      });

      const oldTotal = inv.total;
      const delta = total - oldTotal;
      let balanceAfter: number | undefined;
      let warnings: string[] = [];
      let paid = inv.paidAmount;
      let excess = 0;

      if (delta !== 0) {
        const posted = await this.ledger.post(session, {
          shopId,
          customerId: inv.shopCustomerId,
          type: 'INVOICE_EDIT',
          amount: delta,
          refType: 'invoice',
          refId: inv._id,
          createdBy: userId,
          memo: `${inv.number} rev ${inv.revision + 1}: ${oldTotal} → ${total}`,
          creditCheck: delta > 0 ? { confirmOverLimit: dto.confirmOverLimit } : undefined,
        });
        balanceAfter = posted.balanceAfter;
        warnings = posted.warnings;
        if (total >= paid) {
          if (delta > 0) paid += this.allocation.applyAdvance(posted.advanceBefore, total - paid);
        } else {
          excess = paid - total; // already paid more than the new total: becomes credit
          paid = total;
        }
      }

      const fullyPaid = paid === total;
      const updated = await this.invoices.update(
        session,
        shopId,
        inv._id,
        {
          items: lines,
          subtotal,
          discount,
          total,
          paidAmount: paid,
          dueAmount: total - paid,
          paymentStatus: paymentStatusOf(total, paid),
          ...(fullyPaid ? { fullyPaidAt: inv.fullyPaidAt ?? now } : {}),
          note: dto.note ?? inv.note,
          revision: inv.revision + 1,
          editedAt: now,
          editedBy: userId,
        },
        fullyPaid ? [] : ['fullyPaidAt'],
      );
      if (!updated) throw new NotFoundError('Invoice');
      if (excess > 0) await this.allocation.allocate(session, shopId, inv.shopCustomerId, excess);

      if (balanceAfter === undefined) {
        balanceAfter = (await this.customers.findById(shopId, inv.shopCustomerId, session))?.balance ?? 0;
      }
      await this.outbox.add(session, {
        type: SHOP_EVENTS.invoiceEdited,
        shopId,
        aggregateId: inv._id,
        payload: {
          invoiceId: inv._id.toString(),
          number: inv.number,
          customerId: inv.shopCustomerId.toString(),
          revision: updated.revision,
          oldTotal,
          newTotal: total,
          balanceAfter,
        },
      });
      return {
        invoice: invoiceView(updated),
        customer: { id: inv.shopCustomerId.toString(), balance: balanceAfter },
        warnings,
      };
    });
  }

  /** Cancels a document: a VOID entry reverses it; any payment on it becomes credit (re-allocated FIFO). */
  void(invoiceId: Types.ObjectId, reason: string): Promise<InvoiceResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return withTransaction(this.connection, async (session) => {
      const inv = await this.invoices.findById(shopId, invoiceId, session);
      if (!inv) throw new NotFoundError('Invoice');
      if (inv.status === 'void') throw new DomainError('ALREADY_VOID', 'This invoice is already cancelled');

      const posted = await this.ledger.post(session, {
        shopId,
        customerId: inv.shopCustomerId,
        type: 'VOID',
        amount: -inv.total,
        refType: 'invoice',
        refId: inv._id,
        reversesEntryId: inv.ledgerEntryId,
        createdBy: userId,
        memo: `${inv.number} cancelled: ${reason}`.slice(0, 300),
      });
      const released = inv.paidAmount;
      const updated = await this.invoices.update(session, shopId, inv._id, {
        status: 'void',
        paidAmount: 0,
        dueAmount: 0,
        voidedAt: new Date(),
        voidedBy: userId,
        voidReason: reason,
      });
      if (!updated) throw new NotFoundError('Invoice');
      if (released > 0) await this.allocation.allocate(session, shopId, inv.shopCustomerId, released);

      await this.outbox.add(session, {
        type: SHOP_EVENTS.invoiceVoided,
        shopId,
        aggregateId: inv._id,
        payload: {
          invoiceId: inv._id.toString(),
          number: inv.number,
          customerId: inv.shopCustomerId.toString(),
          total: inv.total,
          reason,
          balanceAfter: posted.balanceAfter,
        },
      });
      return {
        invoice: invoiceView(updated),
        customer: { id: inv.shopCustomerId.toString(), balance: posted.balanceAfter },
        warnings: [],
      };
    });
  }

  async list(query: ListInvoicesQuery, shopId = currentShopId()): Promise<Page<ReturnType<typeof invoiceView>>> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.invoices.list(shopId, {
      customerId: query.customerId ? new Types.ObjectId(query.customerId) : undefined,
      paymentStatus: query.paymentStatus,
      kind: query.kind,
      status: query.status,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      cursor: query.cursor,
      limit,
    });
    return toPage(rows, limit, 'issuedAt', invoiceView);
  }

  async get(invoiceId: Types.ObjectId, shopId = currentShopId()) {
    const inv = await this.invoices.findById(shopId, invoiceId);
    if (!inv) throw new NotFoundError('Invoice');
    return invoiceView(inv);
  }

  async listRevisions(invoiceId: Types.ObjectId, shopId = currentShopId()) {
    if (!(await this.invoices.exists(shopId, invoiceId))) throw new NotFoundError('Invoice');
    const revs = await this.revisions.listForInvoice(shopId, invoiceId);
    return { data: revs.map(revisionView) };
  }

  private async loadCustomer(session: ClientSession, shopId: Types.ObjectId, customerId: Types.ObjectId) {
    const customer = await this.customers.findById(shopId, customerId, session);
    if (!customer) throw new NotFoundError('Customer');
    return customer;
  }

  /**
   * Builds snapshot lines and totals on the server. Client-sent totals are never trusted.
   * Catalog items take name/unit/price from the product unless overridden.
   */
  private async price(
    session: ClientSession,
    shopId: Types.ObjectId,
    items: InvoiceItemDto[],
    invoiceDiscount = 0,
  ): Promise<{ lines: Line[]; subtotal: number; discount: number; total: number }> {
    const productIds = [...new Set(items.filter((i) => i.productId).map((i) => i.productId as string))];
    const products = productIds.length
      ? await this.products.findByIds(shopId, productIds.map((id) => new Types.ObjectId(id)), session)
      : [];
    const byId = new Map(products.map((p) => [p._id.toString(), p]));

    const lines: Line[] = items.map((item, index) => {
      const product = item.productId ? byId.get(item.productId) : undefined;
      if (item.productId && !product) {
        throw new DomainError('PRODUCT_NOT_FOUND', `Line ${index + 1}: product not found`);
      }
      const name = item.name ?? product?.name;
      const unit = item.unit ?? product?.unit;
      const unitPrice = item.unitPrice ?? product?.price;
      if (!name || !unit || unitPrice === undefined) {
        throw new DomainError(
          'LINE_INCOMPLETE',
          `Line ${index + 1}: choose a product or give name, unit and unitPrice`,
          HttpStatus.BAD_REQUEST,
        );
      }
      try {
        const qtyMilli = parseQty(item.qty);
        const gross = lineTotal(unitPrice, qtyMilli);
        const discount = item.discount ?? 0;
        if (discount > gross) {
          throw new DomainError('DISCOUNT_TOO_LARGE', `Line ${index + 1}: discount is more than the line amount`);
        }
        return { productId: product?._id, name, unit, qtyMilli, unitPrice, discount, lineTotal: gross - discount };
      } catch (e) {
        if (e instanceof MoneyError) {
          throw new DomainError('INVALID_LINE', `Line ${index + 1}: ${e.message}`, HttpStatus.BAD_REQUEST);
        }
        throw e;
      }
    });

    const subtotal = sumPoisha(lines.map((l) => l.lineTotal));
    if (invoiceDiscount > subtotal) {
      throw new DomainError('DISCOUNT_TOO_LARGE', 'The discount is more than the invoice amount');
    }
    const total = subtotal - invoiceDiscount;
    if (total <= 0) throw new DomainError('ZERO_TOTAL', 'The invoice total must be more than zero');
    return { lines, subtotal, discount: invoiceDiscount, total };
  }
}
