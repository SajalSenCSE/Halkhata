import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { FieldCipher } from '../../common/crypto';
import { DomainError, NotFoundError } from '../../common/errors';
import { DEFAULT_LIMIT, escapeRegex, keyset, toPage } from '../../common/pagination';
import { currentShopId, currentUserId } from '../../common/tenant';
import { InvoicesService } from '../finance/invoices.service';
import { IdempotencyService } from '../platform/idempotency.service';
import { OutboxService } from '../platform/outbox.service';
import { CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './dto';
import { ShopCustomer } from './shop-customer.schema';

type CustomerRow = ShopCustomer & { _id: Types.ObjectId; createdAt?: Date };

export function customerView(c: CustomerRow) {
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

@Injectable()
export class CustomersService {
  constructor(
    @InjectModel(ShopCustomer.name) private readonly customers: Model<ShopCustomer>,
    private readonly invoices: InvoicesService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxService,
    private readonly cipher: FieldCipher,
  ) {}

  /** Adds a customer; an opening balance from the paper book becomes the first ledger entry (D9). */
  async create(dto: CreateCustomerDto, idempotencyKey: string | undefined) {
    const shopId = currentShopId();
    const userId = currentUserId();
    if (!dto.phone && !dto.email) {
      throw new DomainError('CONTACT_REQUIRED', 'Give the customer’s phone number or email', HttpStatus.BAD_REQUEST);
    }
    if (dto.openingBalanceDate && new Date(dto.openingBalanceDate) > new Date()) {
      throw new DomainError('INVALID_DATE', 'The opening balance date cannot be in the future', HttpStatus.BAD_REQUEST);
    }
    await this.assertContactFree(shopId, dto.phone, dto.email);

    return this.idempotency.execute(idempotencyKey, dto, async (session) => {
      const [customer] = await this.customers.create(
        [
          {
            shopId,
            displayName: dto.displayName,
            searchName: dto.displayName.toLowerCase(),
            phone: dto.phone,
            email: dto.email,
            address: dto.address,
            note: dto.note,
            creditLimit: dto.creditLimit ?? null,
            idDoc: dto.idDoc ? this.encryptIdDoc(dto.idDoc) : undefined,
          },
        ],
        { session },
      );
      let balance = 0;
      if (dto.openingBalance && dto.openingBalance > 0) {
        const { posted } = await this.invoices.createDebitDocument(session, {
          shopId,
          customerId: customer._id,
          kind: 'opening',
          amount: dto.openingBalance,
          issuedAt: dto.openingBalanceDate ? new Date(dto.openingBalanceDate) : undefined,
          memo: 'Opening balance from previous records',
          createdBy: userId,
        });
        balance = posted.balanceAfter;
      }
      await this.outbox.add(session, shopId, 'customer.created', customer._id, {
        customerId: customer._id.toString(),
        openingBalance: dto.openingBalance ?? 0,
      });
      return customerView({ ...customer.toObject(), balance, ledgerSeq: balance ? 1 : 0 });
    });
  }

  async list(query: ListCustomersQuery) {
    const shopId = currentShopId();
    const limit = query.limit ?? DEFAULT_LIMIT;
    const sortBy = query.sort ?? 'name';
    const [field, direction] =
      sortBy === 'balance' ? (['balance', -1] as const) : sortBy === 'recent' ? (['_id', -1] as const) : (['searchName', 1] as const);
    const { filter: cursorFilter, sort } = keyset(field, direction, query.cursor);

    const filter: Record<string, unknown> = { shopId };
    if (query.status) filter.status = query.status;
    if (query.hasDue === true) filter.balance = { $gt: 0 };
    if (query.hasDue === false) filter.balance = { $lte: 0 };
    if (query.q) Object.assign(filter, searchFilter(query.q));

    const rows = await this.customers
      .find(query.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(limit + 1)
      .lean();
    return toPage(rows, limit, field, customerView);
  }

  /** Finds a customer of this shop by exact phone number (used before adding a new one). */
  async lookupByPhone(phone: string) {
    const customer = await this.customers.findOne({ shopId: currentShopId(), phone }).lean();
    return { found: Boolean(customer), customer: customer ? customerView(customer) : null };
  }

  async get(customerId: Types.ObjectId) {
    const customer = await this.customers.findOne({ shopId: currentShopId(), _id: customerId }).lean();
    if (!customer) throw new NotFoundError('Customer');
    return customerView(customer);
  }

  async update(customerId: Types.ObjectId, dto: UpdateCustomerDto) {
    const shopId = currentShopId();
    const customer = await this.customers.findOne({ shopId, _id: customerId });
    if (!customer) throw new NotFoundError('Customer');
    if ((dto.phone && dto.phone !== customer.phone) || (dto.email && dto.email !== customer.email)) {
      await this.assertContactFree(
        shopId,
        dto.phone !== customer.phone ? dto.phone : undefined,
        dto.email !== customer.email ? dto.email : undefined,
      );
      // A changed contact no longer proves the linked account; it must be re-claimed (Phase 3).
      customer.userId = undefined;
    }
    if (dto.displayName !== undefined) {
      customer.displayName = dto.displayName;
      customer.searchName = dto.displayName.toLowerCase();
    }
    if (dto.phone !== undefined) customer.phone = dto.phone;
    if (dto.email !== undefined) customer.email = dto.email;
    if (dto.address !== undefined) customer.address = dto.address;
    if (dto.note !== undefined) customer.note = dto.note;
    if (dto.creditLimit !== undefined) customer.creditLimit = dto.creditLimit;
    if (dto.idDoc !== undefined) customer.idDoc = this.encryptIdDoc(dto.idDoc);
    await customer.save();
    return customerView(customer.toObject());
  }

  /** Inactive customers can't get new invoices, but can still pay. History is never deleted. */
  async setStatus(customerId: Types.ObjectId, status: 'active' | 'inactive') {
    const customer = await this.customers
      .findOneAndUpdate({ shopId: currentShopId(), _id: customerId }, { $set: { status } }, { returnDocument: 'after' })
      .lean();
    if (!customer) throw new NotFoundError('Customer');
    return customerView(customer);
  }

  private async assertContactFree(shopId: Types.ObjectId, phone?: string, email?: string) {
    const or = [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])];
    if (or.length === 0) return;
    const existing = await this.customers.findOne({ shopId, $or: or }).select('_id displayName').lean();
    if (existing) {
      throw new DomainError(
        'CUSTOMER_EXISTS',
        `This phone/email already belongs to your customer "${existing.displayName}"`,
        HttpStatus.CONFLICT,
        [],
        { customerId: existing._id.toString() },
      );
    }
  }

  private encryptIdDoc(idDoc: { type: 'nid' | 'birth_certificate'; number: string }) {
    return { type: idDoc.type, numberEnc: this.cipher.encrypt(idDoc.number), last4: idDoc.number.slice(-4) };
  }
}

/** "01712…" searches phone numbers; anything else is a case-insensitive name prefix. */
function searchFilter(q: string): Record<string, unknown> {
  const digits = q.replace(/[\s-]/g, '');
  if (/^\+?\d{3,}$/.test(digits)) {
    const national = digits.replace(/^\+?880/, '').replace(/^0/, '');
    return { phone: { $regex: `^\\+880${escapeRegex(national)}` } };
  }
  return { searchName: { $regex: `^${escapeRegex(q.toLowerCase())}` } };
}
