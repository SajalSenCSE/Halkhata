import { Module } from '@nestjs/common';
import { FieldCipherProvider } from '../../common/field-cipher.provider';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, FieldCipherProvider],
  exports: [UsersService, FieldCipherProvider],
})
export class UsersModule {}
