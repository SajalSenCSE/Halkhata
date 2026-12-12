import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import type { ShopRole } from '@halkhata/shared';
import { ShopMember } from '../schemas/shop-member.schema';

export type ShopMemberRecord = ShopMember & { _id: Types.ObjectId };

@Injectable()
export class ShopMemberRepository {
  constructor(@InjectModel(ShopMember.name) private readonly model: Model<ShopMember>) {}

  async create(session: ClientSession, data: { shopId: Types.ObjectId; userId: Types.ObjectId; role: ShopRole }) {
    await this.model.create([data], { session });
  }

  findActive(shopId: Types.ObjectId, userId: Types.ObjectId): Promise<ShopMemberRecord | null> {
    return this.model.findOne({ shopId, userId, status: 'active' }).lean<ShopMemberRecord>().exec();
  }

  /** "My shops": a deliberate cross-tenant read, scoped by userId instead. */
  listActiveForUser(userId: Types.ObjectId): Promise<ShopMemberRecord[]> {
    return this.model
      .find({ userId, status: 'active' })
      .setOptions({ crossTenant: true })
      .lean<ShopMemberRecord[]>()
      .exec();
  }
}
