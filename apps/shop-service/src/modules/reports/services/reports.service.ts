import { Injectable } from '@nestjs/common';
import { dhakaDateString, dhakaDayRange } from '@halkhata/shared';
import { currentShopId } from '@halkhata/server-core';
import { CustomerRepository } from '../../customers/repositories/customer.repository';
import { customerView } from '../../customers/views';
import { InvoiceRepository } from '../../finance/repositories/invoice.repository';
import { PaymentRepository } from '../../finance/repositories/payment.repository';

/**
 * The shop's home screen numbers. Computed live from indexed queries for now;
 * Phase 6 moves these to pre-aggregated daily_stats rollups.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly invoices: InvoiceRepository,
    private readonly payments: PaymentRepository,
    private readonly customers: CustomerRepository,
  ) {}

  async dashboard() {
    const shopId = currentShopId();
    const { start, end } = dhakaDayRange();
    const [sales, collected, outstanding, topDebtors] = await Promise.all([
      this.invoices.salesBetween(shopId, start, end),
      this.payments.collectedBetween(shopId, start, end),
      this.customers.outstanding(shopId),
      this.customers.topDebtors(shopId, 5),
    ]);
    return {
      date: dhakaDateString(),
      today: { sales: sales.amount, invoices: sales.count, collected: collected.amount, payments: collected.count },
      outstanding,
      topDebtors: topDebtors.map(customerView),
    };
  }
}
