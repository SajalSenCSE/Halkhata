import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module';
import { Shop, ShopSchema } from './shop.schema';
import { ShopMember, ShopMemberSchema } from './shop-member.schema';
import { ShopAccessGuard } from './shop-access.guard';
import { ShopsController } from './shops.controller';
import { ShopsService } from './shops.service';

@Module({
  imports: [
    UsersModule,
    MongooseModule.forFeature([
      { name: Shop.name, schema: ShopSchema },
      { name: ShopMember.name, schema: ShopMemberSchema },
    ]),
  ],
  controllers: [ShopsController],
  providers: [ShopsService, ShopAccessGuard],
  // Other shop-scoped modules (customers, invoices…) reuse the guard.
  exports: [ShopAccessGuard, MongooseModule, ShopsService],
})
export class ShopsModule {}
