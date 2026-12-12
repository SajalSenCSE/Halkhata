import { Module } from '@nestjs/common';
import { FieldCipherProvider } from '../../common/field-cipher.provider';
import { FinanceModule } from '../finance/finance.module';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  imports: [FinanceModule],
  controllers: [CustomersController],
  providers: [CustomersService, FieldCipherProvider],
})
export class CustomersModule {}
