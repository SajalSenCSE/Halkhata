import { IsIn, IsInt, IsMongoId, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { MAX_AMOUNT_POISHA } from '@halkhata/shared';
import { PageQueryDto } from '../../common/pagination';
import { ToBoolean, Trim } from '../../common/transformers';

export class CreateProductDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(120) nameBn?: string;
  @IsOptional() @IsMongoId() categoryId?: string;
  /** e.g. "kg", "litre", "piece" (see COMMON_UNITS), or any short custom unit. */
  @Trim() @IsString() @MinLength(1) @MaxLength(20) unit!: string;
  /** Poisha per unit. */
  @IsInt() @Min(0) @Max(MAX_AMOUNT_POISHA) price!: number;
  @IsOptional() @Trim() @IsString() @MaxLength(50) sku?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(50) barcode?: string;
}

export class UpdateProductDto {
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(120) nameBn?: string;
  /** null removes the category. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsMongoId() categoryId?: string | null;
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(20) unit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_POISHA) price?: number;
  @IsOptional() @Trim() @IsString() @MaxLength(50) sku?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(50) barcode?: string;
}

export class ListProductsQuery extends PageQueryDto {
  /** Name prefix (English or Bangla). */
  @IsOptional() @Trim() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @IsMongoId() categoryId?: string;
  @IsOptional() @ToBoolean() @IsIn([true, false]) includeArchived?: boolean;
}

export class CategoryDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(60) name!: string;
}
