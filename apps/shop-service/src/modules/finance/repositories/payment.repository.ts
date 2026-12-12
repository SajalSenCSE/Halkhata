import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { keyset } from '@halkhata/server-core';
import { Payment } from '../schemas/payment.schema';

export type PaymentRecord = Payment & { _id: Types.ObjectId; createdAt?: Date };

@Injectable()
export class PaymentRepository {
  constructor(@InjectModel(Payment.name) private readonly model: Model<Payment>) {}

  async create(session: ClientSession, data: Partial<Payment> & { _id: Types.ObjectId }): Promise<PaymentRecord> {
    const [payment] = await this.model.create([data], { session });
    return payment.toObject();
  }

  findById(shopId: Types.ObjectId, id: Types.ObjectId, session?: ClientSession): Promise<PaymentRecord | null> {
    return this.model.findOne({ shopId, _id: id }).session(session ?? null).lean<PaymentRecord>().exec();
  }

  markVoid(session: ClientSession, shopId: Types.ObjectId, id: Types.ObjectId, by: Types.ObjectId, reason: string) {
    return this.model
      .findOneAndUpdate(
        { shopId, _id: id },
        { $set: { status: 'void', voidedAt: new Date(), voidedBy: by, voidReason: reason } },
        { session, returnDocument: 'after' },
      )
      .lean<PaymentRecord>()
      .exec();
  }

  list(
    shopId: Types.ObjectId,
    f: { customerId?: Types.ObjectId; status?: 'succeeded' | 'void'; from?: Date; to?: Date; cursor?: string; limit: number },
  ): Promise<PaymentRecord[]> {
    const { filter: cursorFilter, sort } = keyset('receivedAt', -1, f.cursor);
    const filter: Record<string, unknown> = { shopId };
    if (f.customerId) filter.shopCustomerId = f.customerId;
    if (f.status) filter.status = f.status;
    if (f.from || f.to) {
      filter.receivedAt = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lt: f.to } : {}) };
    }
    return this.model
      .find(f.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(f.limit + 1)
      .lean<PaymentRecord[]>()
      .exec();
  }

  async collectedBetween(shopId: Types.ObjectId, start: Date, end: Date) {
    const [collected] = await this.model.aggregate<{ amount: number; count: number }>([
      { $match: { shopId, receivedAt: { $gte: start, $lt: end }, status: 'succeeded' } },
      { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]);
    return { amount: collected?.amount ?? 0, count: collected?.count ?? 0 };
  }
}
