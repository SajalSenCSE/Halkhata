import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

export const PRICE_HISTORY_CAP = 20;

/**
 * A product a shop sells (docs/ARCHITECTURE.md §6 #7). Invoices copy the name, unit and
 * price at sale time, so editing a product never changes old invoices.
 */
@Schema({ collection: 'products', timestamps: true })
export class Product {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 120 }) name!: string;
  @Prop({ trim: true, maxlength: 120 }) nameBn?: string;
  @Prop({ required: true }) searchName!: string;
  @Prop({ type: Types.ObjectId }) categoryId?: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 20 }) unit!: string;
  /** Poisha per unit. */
  @Prop({ required: true, min: 0, validate: Number.isSafeInteger }) price!: number;
  @Prop({ trim: true, maxlength: 50 }) sku?: string;
  @Prop({ trim: true, maxlength: 50 }) barcode?: string;
  @Prop() archivedAt?: Date;
  /** Last N prices (newest last), capped with $slice. Full history is in the invoices. */
  @Prop({ type: [{ price: Number, from: Date, _id: false }], default: [] })
  priceHistory!: { price: number; from: Date }[];
}

export type ProductDoc = HydratedDocument<Product>;
export const ProductSchema = SchemaFactory.createForClass(Product);

ProductSchema.plugin(tenantScopedPlugin);
ProductSchema.index({ shopId: 1, searchName: 1, _id: 1 });
ProductSchema.index({ shopId: 1, categoryId: 1 });
ProductSchema.index(
  { shopId: 1, barcode: 1 },
  { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } },
);
