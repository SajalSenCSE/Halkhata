import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * A refresh-token record. Each login starts a "family"; every refresh rotates the
 * token (old one revoked, new one issued in the same family). If a revoked token is
 * presented again, someone copied it, so the whole family is revoked.
 */
@Schema({ collection: 'sessions', timestamps: { createdAt: true, updatedAt: false } })
export class Session {
  @Prop({ type: Types.ObjectId, required: true }) userId!: Types.ObjectId;
  @Prop({ required: true, enum: ['user', 'admin'], default: 'user' }) actorType!: 'user' | 'admin';
  @Prop({ required: true }) familyId!: string;
  /** SHA-256 of the refresh token; the token itself is never stored. */
  @Prop({ required: true }) tokenHash!: string;
  @Prop({ required: true }) expiresAt!: Date;
  @Prop() revokedAt?: Date;
  @Prop() revokedReason?: 'rotated' | 'logout' | 'reuse_detected' | 'member_disabled';
  @Prop() userAgent?: string;
  @Prop() ip?: string;
}

export type SessionDocument = HydratedDocument<Session>;
export const SessionSchema = SchemaFactory.createForClass(Session);

SessionSchema.index({ tokenHash: 1 }, { unique: true });
SessionSchema.index({ userId: 1, revokedAt: 1 });
SessionSchema.index({ familyId: 1 });
// MongoDB deletes expired sessions automatically.
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
