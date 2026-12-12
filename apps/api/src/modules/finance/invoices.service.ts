import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { lineTotal, MoneyError, parseQty, sumPoisha } from '@halkhata/shared';
import { DomainError, NotFoundError } from '../../common/errors';
import { DEFAULT_LIMIT, keyset, Page, toPage } from '../../common/pagination';
import { currentShopId, currentUserId } from '../../common/tenant';
import { withTransaction } from '../../database/transaction';
import { Product } from '../catalog/product.schema';
import { ShopCustomer } from '../customers/shop-customer.schema';
import { IdempotencyService } from '../platform/idempotency.service';
import { OutboxService } from '../platform/outbox.service';
import { Shop } from '../shops/shop.schema';
import { AllocationService } from './allocation.service';
import { CreateInvoiceDto, EditInvoiceDto, InvoiceItemDto, ListInvoicesQuery } from './dto';
import { Invoice, InvoiceItem, InvoiceKind, paymentStatusOf } from './invoice.schema';
import { InvoiceRevision } from './invoice-revision.schema';
import { LedgerService } from './ledger.service';
import { nextNumber } from './numbering';
import { invoiceView, revisionView } from './views';

type Line = Omit<InvoiceItem, '_id'>;

export interface InvoiceResult {
  invoice: ReturnType<typeof invoiceView>;
  customer: { id: string; balance: number };
  warnings: string[];
}

@Injectable()
export class InvoicesService {
  constructor(
    @InjectModel(Invoice.name) private readonly invoices: Model<Invoice>,
    @InjectModel(InvoiceRevision.name) private readonly revisions: Model<InvoiceRevision>,
    @InjectModel(Product.name) private readonly products: Model<Product>,
    @InjectModel(ShopCustomer.name) private readonly customers: Model<ShopCustomer>,
    @InjectModel(Shop.name) private readonly shops: Model<Shop>,
    @InjectConnection() private readonly connection: Connection,
    private readonly ledger: LedgerService,
    private readonly allocation: AllocationService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxService,
  ) {}

  /** A new sale on credit (docs/ARCHITECTURE.md §12). */
  createSale(dto: CreateInvoiceDto, idempotencyKey: string | undefined): Promise<InvoiceResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return this.idempotency.execute(idempotencyKey, dto, async (session) => {
      const customer = await this.loadCustomer(session, shopId, dto.customerId);
      if (customer.status !== 'active') {
        throw new DomainError('CUSTOMER_INACTIVE', 'This customer is deactivated');
      }
      const { lines, subtotal, total, discount } = await this.price(session, shopId, dto.items, dto.discount);

      const shop = await this.shops.findById(shopId).select('settings.invoicePrefix').session(session).lean();
      const number = await nextNumber(this.shops, session, shopId, 'invoiceSeq', shop?.settings?.invoicePrefix ?? 'INV');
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

      const [invoice] = await this.invoices.create(
        [
          {
            _id: invoiceId,
            shopId,
            shopCustomerId: customer._id,
            kind: 'sale',
            number,
            issuedAt: new Date(),
            customerSnapshot: { name: customer.displayName, phone: customer.phone },
            items: lines,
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
          },
        ],
        { session },
      );
      await this.outbox.add(session, shopId, 'invoice.created', invoiceId, {
        invoiceId: invoiceId.toString(),
        number,
        customerId: customer._id.toString(),
        total,
        balanceAfter: posted.balanceAfter,
      });
      return {
        invoice: invoiceView(invoice.toObject()),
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
    const number = await nextNumber(this.shops, session, input.shopId, 'invoiceSeq', prefix);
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
    const [doc] = await this.invoices.create(
      [
        {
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
        },
      ],
      { session },
    );
    return { document: doc, posted };
  }

  /**
   * Edits a sale (D4): the previous version is saved to invoice_revisions, the ledger gets
   * only the difference, and the customer is notified "invoice edited old → new".
   */
  edit(invoiceId: Types.ObjectId, dto: EditInvoiceDto): Promise<InvoiceResult> {
    const shopId = currentShopId();
    const userId = currentUserId();
    return withTransaction(this.connection, async (session) => {
      const inv = await this.invoices.findOne({ shopId, _id: invoiceId }).session(session);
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
      await this.revisions.create(
        [
          {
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
          },
        ],
        { session },
      );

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

      inv.set({
        items: lines,
        subtotal,
        discount,
        total,
        paidAmount: paid,
        dueAmount: total - paid,
        paymentStatus: paymentStatusOf(total, paid),
        fullyPaidAt: paid === total ? (inv.fullyPaidAt ?? now) : undefined,
        note: dto.note ?? inv.note,
        revision: inv.revision + 1,
        editedAt: now,
        editedBy: userId,
      });
      await inv.save({ session });
      if (excess > 0) await this.allocation.allocate(session, shopId, inv.shopCustomerId, excess);

      if (balanceAfter === undefined) {
        const c = await this.customers.findOne({ shopId, _id: inv.shopCustomerId }).select('balance').session(session).lean();
        balanceAfter = c?.balance ?? 0;
      }
      await this.outbox.add(session, shopId, 'invoice.edited', inv._id, {
        invoiceId: inv._id.toString(),
        number: inv.number,
        customerId: inv.shopCustomerId.toString(),
        revision: inv.revision,
        oldTotal,
        newTotal: total,
        balanceAfter,
      });
      return {
        invoice: invoiceView(inv.toObject()),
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
      const inv = await this.invoices.findOne({ shopId, _id: invoiceId }).session(session);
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
      inv.set({
        status: 'void',
        paidAmount: 0,
        dueAmount: 0,
        voidedAt: new Date(),
        voidedBy: userId,
        voidReason: reason,
      });
      await inv.save({ session });
      if (released > 0) await this.allocation.allocate(session, shopId, inv.shopCustomerId, released);

      await this.outbox.add(session, shopId, 'invoice.voided', inv._id, {
        invoiceId: inv._id.toString(),
        number: inv.number,
        customerId: inv.shopCustomerId.toString(),
        total: inv.total,
        reason,
        balanceAfter: posted.balanceAfter,
      });
      return {
        invoice: invoiceView(inv.toObject()),
        customer: { id: inv.shopCustomerId.toString(), balance: posted.balanceAfter },
        warnings: [],
      };
    });
  }

  async list(query: ListInvoicesQuery): Promise<Page<ReturnType<typeof invoiceView>>> {
    const shopId = currentShopId();
    const limit = query.limit ?? DEFAULT_LIMIT;
    const { filter: cursorFilter, sort } = keyset('issuedAt', -1, query.cursor);
    const filter: Record<string, unknown> = { shopId };
    if (query.customerId) filter.shopCustomerId = new Types.ObjectId(query.customerId);
    if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
    if (query.kind) filter.kind = query.kind;
    if (query.status) filter.status = query.status;
    if (query.from || query.to) {
      filter.issuedAt = {
        ...(query.from ? { $gte: new Date(query.from) } : {}),
        ...(query.to ? { $lt: new Date(query.to) } : {}),
      };
    }
    // The cursor condition is ANDed separately so it can't overwrite the date range.
    const rows = await this.invoices
      .find(query.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(limit + 1)
      .lean();
    return toPage(rows, limit, 'issuedAt', invoiceView);
  }

  async get(invoiceId: Types.ObjectId) {
    const inv = await this.invoices.findOne({ shopId: currentShopId(), _id: invoiceId }).lean();
    if (!inv) throw new NotFoundError('Invoice');
    return invoiceView(inv);
  }

  async listRevisions(invoiceId: Types.ObjectId) {
    const shopId = currentShopId();
    if (!(await this.invoices.exists({ shopId, _id: invoiceId }))) throw new NotFoundError('Invoice');
    const revs = await this.revisions.find({ shopId, invoiceId }).sort({ revision: -1 }).lean();
    return { data: revs.map(revisionView) };
  }

  private async loadCustomer(session: ClientSession, shopId: Types.ObjectId, customerId: string | Types.ObjectId) {
    const customer = await this.customers
      .findOne({ shopId, _id: new Types.ObjectId(customerId) })
      .session(session)
      .lean();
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
      ? await this.products
          .find({ shopId, _id: { $in: productIds.map((id) => new Types.ObjectId(id)) } })
          .session(session)
          .lean()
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
        return {
          productId: product?._id,
          name,
          unit,
          qtyMilli,
          unitPrice,
          discount,
          lineTotal: gross - discount,
        };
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
