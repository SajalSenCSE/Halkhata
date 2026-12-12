import { HttpStatus, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { SHOP_EVENTS } from '@halkhata/shared';
import { currentShopId, currentUserId, DEFAULT_LIMIT, DomainError, FieldCipher, NotFoundError, toPage } from '@halkhata/server-core';
import { OutboxRepository } from '../../events/shop-outbox';
import { InvoicesService } from '../../finance/services/invoices.service';
import { IdempotencyService } from '../../platform/services/idempotency.service';
import { CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from '../dto';
import { CustomerRepository } from '../repositories/customer.repository';
import { customerView } from '../views';

@Injectable()
export class CustomersService {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly invoices: InvoicesService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxRepository,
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
      const customer = await this.customers.create(session, {
        shopId,
        displayName: dto.displayName,
        searchName: dto.displayName.toLowerCase(),
        phone: dto.phone,
        email: dto.email,
        address: dto.address,
        note: dto.note,
        creditLimit: dto.creditLimit ?? null,
        idDoc: dto.idDoc ? this.encryptIdDoc(dto.idDoc) : undefined,
      });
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
      await this.outbox.add(session, {
        type: SHOP_EVENTS.customerCreated,
        shopId,
        aggregateId: customer._id,
        payload: { customerId: customer._id.toString(), openingBalance: dto.openingBalance ?? 0 },
      });
      return customerView({ ...customer, balance, ledgerSeq: balance ? 1 : 0 });
    });
  }

  async list(query: ListCustomersQuery) {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const { rows, field } = await this.customers.list(currentShopId(), {
      status: query.status,
      hasDue: query.hasDue,
      q: query.q,
      sort: query.sort ?? 'name',
      cursor: query.cursor,
      limit,
    });
    return toPage(rows, limit, field, customerView);
  }

  /** Finds a customer of this shop by exact phone number (used before adding a new one). */
  async lookupByPhone(phone: string) {
    const customer = await this.customers.findByPhone(currentShopId(), phone);
    return { found: Boolean(customer), customer: customer ? customerView(customer) : null };
  }

  async get(customerId: Types.ObjectId) {
    const customer = await this.customers.findById(currentShopId(), customerId);
    if (!customer) throw new NotFoundError('Customer');
    return customerView(customer);
  }

  async update(customerId: Types.ObjectId, dto: UpdateCustomerDto) {
    const shopId = currentShopId();
    const customer = await this.customers.findById(shopId, customerId);
    if (!customer) throw new NotFoundError('Customer');

    const set: Record<string, unknown> = {};
    const unset: string[] = [];
    const phoneChanged = dto.phone !== undefined && dto.phone !== customer.phone;
    const emailChanged = dto.email !== undefined && dto.email !== customer.email;
    if (phoneChanged || emailChanged) {
      await this.assertContactFree(shopId, phoneChanged ? dto.phone : undefined, emailChanged ? dto.email : undefined);
      // A changed contact no longer proves the linked account; it must be re-claimed.
      unset.push('userId');
    }
    if (dto.displayName !== undefined) {
      set.displayName = dto.displayName;
      set.searchName = dto.displayName.toLowerCase();
    }
    if (dto.phone !== undefined) set.phone = dto.phone;
    if (dto.email !== undefined) set.email = dto.email;
    if (dto.address !== undefined) set.address = dto.address;
    if (dto.note !== undefined) set.note = dto.note;
    if (dto.creditLimit !== undefined) set.creditLimit = dto.creditLimit;
    if (dto.idDoc !== undefined) set.idDoc = this.encryptIdDoc(dto.idDoc);

    const updated = await this.customers.update(shopId, customerId, set, unset);
    if (!updated) throw new NotFoundError('Customer');
    return customerView(updated);
  }

  /** Inactive customers can't get new invoices, but can still pay. History is never deleted. */
  async setStatus(customerId: Types.ObjectId, status: 'active' | 'inactive') {
    const customer = await this.customers.update(currentShopId(), customerId, { status });
    if (!customer) throw new NotFoundError('Customer');
    return customerView(customer);
  }

  private async assertContactFree(shopId: Types.ObjectId, phone?: string, email?: string) {
    const existing = await this.customers.findByContact(shopId, phone, email);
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
