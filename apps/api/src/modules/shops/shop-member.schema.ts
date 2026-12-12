import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { SHOP_PERMISSIONS, SHOP_ROLES, type ShopPermission, type ShopRole } from '@halkhata/shared';
import { tenantScopedPlugin } from '../../database/tenant.plugin';

/** Who can work in which shop, and with which role (docs/ARCHITECTURE.md §6 #5). */
@Schema({ collection: 'shop_members', timestamps: true })
export class ShopMember {
  @Prop({ type: Types.ObjectId, required: true }) shopId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) userId!: Types.ObjectId;
  @Prop({ type: String, required: true, enum: SHOP_ROLES }) role!: ShopRole;
  /** Extra permissions granted on top of the role's defaults (v1.1). */
  @Prop({ type: [String], enum: SHOP_PERMISSIONS, default: [] }) extraPermissions!: ShopPermission[];
  @Prop({ default: 'active', enum: ['active', 'disabled'] }) status!: 'active' | 'disabled';
}

export type ShopMemberDoc = HydratedDocument<ShopMember>;
export const ShopMemberSchema = SchemaFactory.createForClass(ShopMember);

ShopMemberSchema.plugin(tenantScopedPlugin);
ShopMemberSchema.index({ shopId: 1, userId: 1 }, { unique: true });
ShopMemberSchema.index({ userId: 1, status: 1 }); // "my shops"
