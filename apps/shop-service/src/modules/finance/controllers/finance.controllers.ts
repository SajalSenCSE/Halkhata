import { Body, Controller, Get, Headers, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { ApiIdempotencyKey, ObjectIdPipe } from '@halkhata/server-core';
import { RequireShopPermission, ShopAccessGuard } from '../../shops/guards/shop-access.guard';
import { AccountsService } from '../services/accounts.service';
import {
  CreateAdjustmentDto,
  CreateInvoiceDto,
  EditInvoiceDto,
  LedgerQuery,
  ListInvoicesQuery,
  ListPaymentsQuery,
  RecordPaymentDto,
  VoidDto,
} from '../dto';
import { InvoicesService } from '../services/invoices.service';
import { PaymentsService } from '../services/payments.service';

const IDEMPOTENCY_HEADER = 'idempotency-key';

@ApiTags('Invoices')
@Controller('v1/shops/:shopId/invoices')
@UseGuards(ShopAccessGuard)
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Post()
  @RequireShopPermission('invoices.create')
  @ApiIdempotencyKey()
  create(@Body() dto: CreateInvoiceDto, @Headers(IDEMPOTENCY_HEADER) key?: string) {
    return this.invoices.createSale(dto, key);
  }

  @Get()
  @RequireShopPermission('customers.read')
  list(@Query() query: ListInvoicesQuery) {
    return this.invoices.list(query);
  }

  @Get(':invoiceId')
  @RequireShopPermission('customers.read')
  get(@Param('invoiceId', ObjectIdPipe) id: Types.ObjectId) {
    return this.invoices.get(id);
  }

  @Put(':invoiceId')
  @RequireShopPermission('invoices.edit')
  edit(@Param('invoiceId', ObjectIdPipe) id: Types.ObjectId, @Body() dto: EditInvoiceDto) {
    return this.invoices.edit(id, dto);
  }

  @Get(':invoiceId/revisions')
  @RequireShopPermission('customers.read')
  revisions(@Param('invoiceId', ObjectIdPipe) id: Types.ObjectId) {
    return this.invoices.listRevisions(id);
  }

  @Post(':invoiceId/void')
  @RequireShopPermission('invoices.void')
  void(@Param('invoiceId', ObjectIdPipe) id: Types.ObjectId, @Body() dto: VoidDto) {
    return this.invoices.void(id, dto.reason);
  }
}

@ApiTags('Payments')
@Controller('v1/shops/:shopId/payments')
@UseGuards(ShopAccessGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @RequireShopPermission('payments.record')
  @ApiIdempotencyKey()
  record(@Body() dto: RecordPaymentDto, @Headers(IDEMPOTENCY_HEADER) key?: string) {
    return this.payments.record(dto, key);
  }

  @Get()
  @RequireShopPermission('customers.read')
  list(@Query() query: ListPaymentsQuery) {
    return this.payments.list(query);
  }

  @Get(':paymentId')
  @RequireShopPermission('customers.read')
  get(@Param('paymentId', ObjectIdPipe) id: Types.ObjectId) {
    return this.payments.get(id);
  }

  @Post(':paymentId/void')
  @RequireShopPermission('ledger.adjust')
  void(@Param('paymentId', ObjectIdPipe) id: Types.ObjectId, @Body() dto: VoidDto) {
    return this.payments.void(id, dto.reason);
  }
}

@ApiTags('Customer account (ledger, adjustments)')
@Controller('v1/shops/:shopId/customers/:customerId')
@UseGuards(ShopAccessGuard)
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get('ledger')
  @RequireShopPermission('customers.read')
  statement(@Param('customerId', ObjectIdPipe) id: Types.ObjectId, @Query() query: LedgerQuery) {
    return this.accounts.statement(id, query);
  }

  @Post('adjustments')
  @RequireShopPermission('ledger.adjust')
  @ApiIdempotencyKey()
  adjust(
    @Param('customerId', ObjectIdPipe) id: Types.ObjectId,
    @Body() dto: CreateAdjustmentDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ) {
    return this.accounts.adjust(id, dto, key);
  }

  /** Checks that this customer's balance, ledger and invoices all agree. */
  @Get('reconcile')
  @RequireShopPermission('reports.read')
  reconcile(@Param('customerId', ObjectIdPipe) id: Types.ObjectId) {
    return this.accounts.reconcile(id);
  }
}
