import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Types } from 'mongoose';
import { ObjectIdPipe } from '../../common/object-id.pipe';
import { RequireShopPermission, ShopAccessGuard } from '../shops/shop-access.guard';
import { CustomersService } from './customers.service';
import { CreateCustomerDto, ListCustomersQuery, LookupQuery, SetStatusDto, UpdateCustomerDto } from './dto';

@Controller('shops/:shopId/customers')
@UseGuards(ShopAccessGuard)
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Post()
  @RequireShopPermission('customers.write')
  create(@Body() dto: CreateCustomerDto, @Headers('idempotency-key') key?: string) {
    return this.customers.create(dto, key);
  }

  @Get()
  @RequireShopPermission('customers.read')
  list(@Query() query: ListCustomersQuery) {
    return this.customers.list(query);
  }

  // Declared before ':customerId' so "lookup" isn't treated as an id.
  @Get('lookup')
  @RequireShopPermission('customers.read')
  lookup(@Query() query: LookupQuery) {
    return this.customers.lookupByPhone(query.phone);
  }

  @Get(':customerId')
  @RequireShopPermission('customers.read')
  get(@Param('customerId', ObjectIdPipe) id: Types.ObjectId) {
    return this.customers.get(id);
  }

  @Patch(':customerId')
  @RequireShopPermission('customers.write')
  update(@Param('customerId', ObjectIdPipe) id: Types.ObjectId, @Body() dto: UpdateCustomerDto) {
    return this.customers.update(id, dto);
  }

  @Post(':customerId/status')
  @RequireShopPermission('customers.write')
  setStatus(@Param('customerId', ObjectIdPipe) id: Types.ObjectId, @Body() dto: SetStatusDto) {
    return this.customers.setStatus(id, dto.status);
  }
}
