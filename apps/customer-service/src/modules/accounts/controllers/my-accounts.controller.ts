import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { CurrentUserId, ObjectIdPipe, PageQueryDto } from '@halkhata/server-core';
import { MyAccountsService } from '../services/my-accounts.service';

/** The logged-in customer's accounts at the shops they buy from. Read-only. */
@ApiTags('My dues (customer app)')
@Controller('v1/me/accounts')
export class MyAccountsController {
  constructor(private readonly accounts: MyAccountsService) {}

  @Get()
  list(@CurrentUserId() userId: string) {
    return this.accounts.list(userId);
  }

  @Get(':accountId/invoices')
  invoices(
    @CurrentUserId() userId: string,
    @Param('accountId', ObjectIdPipe) accountId: Types.ObjectId,
    @Query() page: PageQueryDto,
  ) {
    return this.accounts.invoices(userId, accountId.toString(), page);
  }

  @Get(':accountId/invoices/:invoiceId')
  invoice(
    @CurrentUserId() userId: string,
    @Param('accountId', ObjectIdPipe) accountId: Types.ObjectId,
    @Param('invoiceId', ObjectIdPipe) invoiceId: Types.ObjectId,
  ) {
    return this.accounts.invoice(userId, accountId.toString(), invoiceId.toString());
  }

  @Get(':accountId/ledger')
  ledger(
    @CurrentUserId() userId: string,
    @Param('accountId', ObjectIdPipe) accountId: Types.ObjectId,
    @Query() page: PageQueryDto,
  ) {
    return this.accounts.ledger(userId, accountId.toString(), page);
  }
}
