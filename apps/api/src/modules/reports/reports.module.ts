import { Controller, Get, Injectable, Module, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { dhakaDateString, dhakaDayRange } from '@halkhata/shared';
import { currentShopId } from '../../common/tenant';
import { customerView } from '../customers/customers.service';
import { ShopCustomer } from '../customers/shop-customer.schema';
import { Invoice } from '../finance/invoice.schema';
import { Payment } from '../finance/payment.schema';
import { RequireShopPermission, ShopAccessGuard } from '../shops/shop-access.guard';

/**
 * The shop's home screen numbers. Computed live from indexed queries for now;
 * Phase 6 moves these to pre-aggregated daily_stats rollups.
 */
@Injectable()
export class ReportsService {
  constructor(
    @InjectModel(Invoice.name) private readonly invoices: Model<Invoice>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectModel(ShopCustomer.name) private readonly customers: Model<ShopCustomer>,
  ) {}

  async dashboard() {
    const shopId = currentShopId();
    const { start, end } = dhakaDayRange();

    const [sales] = await this.invoices.aggregate<{ amount: number; count: number }>([
      { $match: { shopId, issuedAt: { $gte: start, $lt: end }, kind: 'sale', status: 'posted' } },
      { $group: { _id: null, amount: { $sum: '$total' }, count: { $sum: 1 } } },
    ]);
    const [collected] = await this.payments.aggregate<{ amount: number; count: number }>([
      { $match: { shopId, receivedAt: { $gte: start, $lt: end }, status: 'succeeded' } },
      { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]);
    const [dues] = await this.customers.aggregate<{ amount: number; customers: number }>([
      { $match: { shopId, balance: { $gt: 0 } } },
      { $group: { _id: null, amount: { $sum: '$balance' }, customers: { $sum: 1 } } },
    ]);
    const topDebtors = await this.customers
      .find({ shopId, balance: { $gt: 0 } })
      .sort({ balance: -1, _id: -1 })
      .limit(5)
      .lean();

    return {
      date: dhakaDateString(),
      today: {
        sales: sales?.amount ?? 0,
        invoices: sales?.count ?? 0,
        collected: collected?.amount ?? 0,
        payments: collected?.count ?? 0,
      },
      outstanding: { amount: dues?.amount ?? 0, customers: dues?.customers ?? 0 },
      topDebtors: topDebtors.map(customerView),
    };
  }
}

@Controller('shops/:shopId/reports')
@UseGuards(ShopAccessGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('dashboard')
  @RequireShopPermission('reports.read')
  dashboard() {
    return this.reports.dashboard();
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
