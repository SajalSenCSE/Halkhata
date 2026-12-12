import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { IdempotencyRecord } from '../schemas/idempotency.schema';

export type IdempotencyRow = IdempotencyRecord & { _id: Types.ObjectId };

@Injectable()
export class IdempotencyRepository {
  constructor(@InjectModel(IdempotencyRecord.name) private readonly model: Model<IdempotencyRecord>) {}

  find(shopId: Types.ObjectId, key: string): Promise<IdempotencyRow | null> {
    return this.model.findOne({ shopId, key }).lean<IdempotencyRow>().exec();
  }

  /** Inserting the key first makes a concurrent duplicate fail on the unique index. */
  async claim(session: ClientSession, shopId: Types.ObjectId, key: string, requestHash: string) {
    const [record] = await this.model.create([{ shopId, key, requestHash }], { session });
    return record._id;
  }

  async saveResponse(session: ClientSession, shopId: Types.ObjectId, id: Types.ObjectId, response: unknown) {
    await this.model.updateOne({ shopId, _id: id }, { $set: { response } }, { session });
  }
}
