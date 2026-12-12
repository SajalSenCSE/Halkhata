import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MAX_AMOUNT_POISHA } from '@halkhata/shared';
import { PageQueryDto } from '@halkhata/server-core';
import { ToDecimalString, Trim } from '@halkhata/server-core';
import { MAX_INVOICE_LINES } from './schemas/invoice.schema';

/** All money fields are integer poisha (README §5.2). */
const Money = () => [IsInt(), Min(0), Max(MAX_AMOUNT_POISHA)];
const PositiveMoney = () => [IsInt(), Min(1), Max(MAX_AMOUNT_POISHA)];
function apply(...decorators: PropertyDecorator[]): PropertyDecorator {
  return (target, key) => decorators.forEach((d) => d(target, key));
}

export class InvoiceItemDto {
  /** Pick a product from the catalog… */
  @IsOptional() @IsMongoId() productId?: string;
  /** …or type an item that isn't in the catalog (then name, unit and unitPrice are required). */
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(20) unit?: string;
  /** "5", "0.25" or 5. Up to 3 decimal places. */
  @ToDecimalString()
  @Matches(/^\d{1,7}(\.\d{1,3})?$/, { message: 'qty must be a positive number with up to 3 decimals' })
  qty!: string;
  /** Poisha. Defaults to the product's current price; may be overridden (counter bargaining). */
  @IsOptional() @apply(...Money()) unitPrice?: number;
  @IsOptional() @apply(...Money()) discount?: number;
}

export class CreateInvoiceDto {
  @IsMongoId() customerId!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_INVOICE_LINES)
  @ValidateNested({ each: true })
  @Type(() => InvoiceItemDto)
  items!: InvoiceItemDto[];
  @IsOptional() @apply(...Money()) discount?: number;
  @IsOptional() @Trim() @IsString() @MaxLength(500) note?: string;
  /** Required (true) when the sale takes the customer over their credit limit under the 'warn' policy. */
  @IsOptional() @IsBoolean() confirmOverLimit?: boolean;
}

export class EditInvoiceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_INVOICE_LINES)
  @ValidateNested({ each: true })
  @Type(() => InvoiceItemDto)
  items!: InvoiceItemDto[];
  @IsOptional() @apply(...Money()) discount?: number;
  @IsOptional() @Trim() @IsString() @MaxLength(500) note?: string;
  /** The revision the owner was looking at; a newer one means someone else edited it first. */
  @IsInt() @Min(1) expectedRevision!: number;
  @IsOptional() @Trim() @IsString() @MaxLength(300) editReason?: string;
  @IsOptional() @IsBoolean() confirmOverLimit?: boolean;
}

export class VoidDto {
  @Trim() @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

export class ListInvoicesQuery extends PageQueryDto {
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsIn(['unpaid', 'partial', 'paid']) paymentStatus?: 'unpaid' | 'partial' | 'paid';
  @IsOptional() @IsIn(['sale', 'opening', 'adjustment']) kind?: 'sale' | 'opening' | 'adjustment';
  @IsOptional() @IsIn(['posted', 'void']) status?: 'posted' | 'void';
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class RecordPaymentDto {
  @IsMongoId() customerId!: string;
  @apply(...PositiveMoney()) amount!: number;
  /** Optional reference, e.g. a bKash TrxID typed by the owner. */
  @IsOptional() @Trim() @IsString() @MaxLength(100) reference?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) note?: string;
}

export class ListPaymentsQuery extends PageQueryDto {
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsIn(['succeeded', 'void']) status?: 'succeeded' | 'void';
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class CreateAdjustmentDto {
  /** debit = customer owes more; credit = customer owes less. */
  @IsIn(['debit', 'credit']) direction!: 'debit' | 'credit';
  @apply(...PositiveMoney()) amount!: number;
  @Trim() @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

export class LedgerQuery extends PageQueryDto {}
