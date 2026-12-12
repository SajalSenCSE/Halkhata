import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { InternalServiceGuard, ObjectIdPipe, Public } from '@halkhata/server-core';
import { ForUserPageQuery, ForUserQuery } from '../dto';
import { CustomerAccountsService } from '../services/customer-accounts.service';

/** For customer-service: a person's accounts at the shops they buy from (read-only). */
@ApiExcludeController()
@Controller('internal/customer-accounts')
@Public()
@UseGuards(InternalServiceGuard)
export class InternalCustomerAccountsController {
  constructor(private readonly accounts: CustomerAccountsService) {}

  @Get()
  list(@Query() q: ForUserQuery) {
    return this.accounts.list(new Types.ObjectId(q.userId));
  }

  @Get(':accountId/invoices')
  invoices(@Param('accountId', ObjectIdPipe) accountId: Types.ObjectId, @Query() q: ForUserPageQuery) {
    return this.accounts.invoices(new Types.ObjectId(q.userId), accountId, q);
  }

  @Get(':accountId/invoices/:invoiceId')
  invoice(
    @Param('accountId', ObjectIdPipe) accountId: Types.ObjectId,
    @Param('invoiceId', ObjectIdPipe) invoiceId: Types.ObjectId,
    @Query() q: ForUserQuery,
  ) {
    return this.accounts.invoice(new Types.ObjectId(q.userId), accountId, invoiceId);
  }

  @Get(':accountId/ledger')
  ledger(@Param('accountId', ObjectIdPipe) accountId: Types.ObjectId, @Query() q: ForUserPageQuery) {
    return this.accounts.ledger(new Types.ObjectId(q.userId), accountId, q);
  }
}
