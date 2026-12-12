import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { Kyc, KycStatus, User } from '../schemas/user.schema';

export type UserRecord = User & { _id: Types.ObjectId; createdAt?: Date };

/** Data access for `users`. No business rules here: those live in the services. */
@Injectable()
export class UserRepository {
  constructor(@InjectModel(User.name) private readonly model: Model<User>) {}

  findById(id: string | Types.ObjectId): Promise<UserRecord | null> {
    return this.model.findById(id).lean();
  }

  /** identifier = E.164 phone or lower-cased email. */
  findByIdentifier(identifier: string, withPassword = false): Promise<UserRecord | null> {
    const query = this.model.findOne(this.identifierFilter(identifier));
    return (withPassword ? query.select('+passwordHash') : query).lean();
  }

  async existsByIdentifier(identifier: string): Promise<boolean> {
    return Boolean(await this.model.exists(this.identifierFilter(identifier)));
  }

  async create(data: Partial<User>, session?: ClientSession): Promise<UserRecord> {
    const [doc] = await this.model.create([data], { session });
    return doc.toObject();
  }

  async updateProfile(id: string, patch: Pick<Partial<User>, 'name' | 'locale'>): Promise<UserRecord | null> {
    return this.model.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' }).lean();
  }

  async setPassword(id: Types.ObjectId, passwordHash: string): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { passwordHash } });
  }

  async touchLogin(id: Types.ObjectId): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { lastLoginAt: new Date() } });
  }

  async setKyc(id: string, kyc: Kyc, session?: ClientSession): Promise<UserRecord | null> {
    return this.model.findByIdAndUpdate(id, { $set: { kyc } }, { returnDocument: 'after', session }).lean();
  }

  /** Records an admin decision; only a pending KYC can be reviewed. */
  async reviewKyc(id: string, status: Extract<KycStatus, 'verified' | 'rejected'>, reason?: string) {
    return this.model
      .findOneAndUpdate(
        { _id: id, 'kyc.status': 'pending' },
        {
          $set: { 'kyc.status': status, 'kyc.reviewedAt': new Date(), 'kyc.rejectReason': reason },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** Admin review queue, oldest submission first. */
  listByKycStatus(status: KycStatus, limit: number, afterId?: string): Promise<UserRecord[]> {
    return this.model
      .find({ 'kyc.status': status, ...(afterId ? { _id: { $gt: new Types.ObjectId(afterId) } } : {}) })
      .sort({ _id: 1 })
      .limit(limit)
      .lean();
  }

  private identifierFilter(identifier: string) {
    return identifier.includes('@') ? { email: identifier } : { phone: identifier };
  }
}
