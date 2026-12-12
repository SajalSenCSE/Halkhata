import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { NotFoundError } from '@halkhata/server-core';
import { CustomerRecord, CustomerRepository } from '../../customers/repositories/customer.repository';
import { AccountsService } from '../../finance/services/accounts.service';
import { InvoicesService } from '../../finance/services/invoices.service';
import { ShopRepository } from '../../shops/repositories/shop.repository';

/**
 * Read-only views of a person's accounts at the shops they buy from (customer app).
 * Every call first proves the account belongs to the user, then reads with that
 * account's shopId, so one customer can never see another's records.
 */
@Injectable()
export class CustomerAccountsService {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly shops: ShopRepository,
    private readonly invoiceService: InvoicesService,
    private readonly accountService: AccountsService,
  ) {}

  async list(userId: Types.ObjectId) {
    const accounts = await this.customers.listForUser(userId);
    const shops = await this.shops.findByIds([...new Set(accounts.map((a) => a.shopId.toString()))].map((id) => new Types.ObjectId(id)));
    const byId = new Map(shops.map((s) => [s._id.toString(), s]));
    return {
      data: accounts.map((a) => {
        const shop = byId.get(a.shopId.toString());
        return {
          id: a._id.toString(),
          shop: shop ? { id: shop._id.toString(), name: shop.name, phone: shop.phone ?? null, address: shop.address } : null,
          displayName: a.displayName,
          balance: a.balance,
          lastInvoiceAt: a.lastInvoiceAt ?? null,
          lastPaymentAt: a.lastPaymentAt ?? null,
        };
      }),
    };
  }

  async invoices(userId: Types.ObjectId, accountId: Types.ObjectId, page: { cursor?: string; limit?: number }) {
    const account = await this.own(userId, accountId);
    return this.invoiceService.list({ ...page, customerId: accountId.toString() }, account.shopId);
  }

  async invoice(userId: Types.ObjectId, accountId: Types.ObjectId, invoiceId: Types.ObjectId) {
    const account = await this.own(userId, accountId);
    const invoice = await this.invoiceService.get(invoiceId, account.shopId);
    if (invoice.customerId !== accountId.toString()) throw new NotFoundError('Invoice');
    const revisions = await this.invoiceService.listRevisions(invoiceId, account.shopId);
    return { ...invoice, revisions: revisions.data };
  }

  async ledger(userId: Types.ObjectId, accountId: Types.ObjectId, page: { cursor?: string; limit?: number }) {
    const account = await this.own(userId, accountId);
    return this.accountService.statement(accountId, page, account.shopId);
  }

  private async own(userId: Types.ObjectId, accountId: Types.ObjectId): Promise<CustomerRecord> {
    const account = await this.customers.findForUser(userId, accountId);
    if (!account) throw new NotFoundError('Account');
    return account;
  }
}
