import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Session } from '../schemas/session.schema';

type RevokeReason = NonNullable<Session['revokedReason']>;

/** Data access for refresh-token sessions. */
@Injectable()
export class SessionRepository {
  constructor(@InjectModel(Session.name) private readonly model: Model<Session>) {}

  async create(data: Omit<Session, 'revokedAt' | 'revokedReason'>) {
    const doc = await this.model.create(data);
    return { id: doc.id as string };
  }

  /**
   * Atomically revokes a live token and returns its session. Two parallel refreshes
   * with the same token can't both succeed: only one matches "not yet revoked".
   */
  consume(tokenHash: string, actorType: Session['actorType']) {
    return this.model
      .findOneAndUpdate(
        { tokenHash, actorType, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
        { $set: { revokedAt: new Date(), revokedReason: 'rotated' } },
      )
      .lean();
  }

  findByTokenHash(tokenHash: string) {
    return this.model.findOne({ tokenHash }).lean();
  }

  async revokeByTokenHash(tokenHash: string, reason: RevokeReason): Promise<void> {
    await this.model.updateOne(
      { tokenHash, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
  }

  async revokeFamily(familyId: string, reason: RevokeReason): Promise<void> {
    await this.model.updateMany(
      { familyId, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
  }

  async revokeAllForUser(userId: Types.ObjectId, reason: RevokeReason): Promise<void> {
    await this.model.updateMany(
      { userId, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
  }
}
