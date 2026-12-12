import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { USER_KYC_SUBMITTED } from '@halkhata/shared';
import { ConflictError, DomainError, FieldCipher, NotFoundError, withTransaction } from '@halkhata/server-core';
import { OutboxRepository } from '../../events/gateway-outbox';
import { SubmitKycDto, UpdateProfileDto } from '../dto';
import { UserRecord, UserRepository } from '../repositories/user.repository';

/** What the user (and other services) may see about a user. Never the password or NID number. */
export function toPublicUser(user: UserRecord) {
  return {
    id: user._id.toString(),
    name: user.name,
    phone: user.phone ?? null,
    email: user.email ?? null,
    phoneVerified: Boolean(user.phoneVerifiedAt),
    emailVerified: Boolean(user.emailVerifiedAt),
    locale: user.locale,
    status: user.status,
    kyc: {
      status: user.kyc?.status ?? 'none',
      docType: user.kyc?.docType ?? null,
      numberLast4: user.kyc?.numberLast4 ?? null,
      nameOnDoc: user.kyc?.nameOnDoc ?? null,
      submittedAt: user.kyc?.submittedAt ?? null,
      rejectReason: user.kyc?.rejectReason ?? null,
    },
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly users: UserRepository,
    private readonly outbox: OutboxRepository,
    private readonly cipher: FieldCipher,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async get(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError('User');
    return toPublicUser(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.users.updateProfile(userId, {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.locale !== undefined ? { locale: dto.locale } : {}),
    });
    if (!user) throw new NotFoundError('User');
    return toPublicUser(user);
  }

  /** Identity details for review (D8). The number is encrypted; only the last 4 digits stay readable. */
  async submitKyc(userId: string, dto: SubmitKycDto) {
    const current = await this.users.findById(userId);
    if (!current) throw new NotFoundError('User');
    if (current.kyc?.status === 'verified') {
      throw new ConflictError('KYC_ALREADY_VERIFIED', 'Your identity is already verified');
    }
    const updated = await withTransaction(this.connection, async (session) => {
      const user = await this.users.setKyc(
        userId,
        {
          docType: dto.docType,
          numberEnc: this.cipher.encrypt(dto.number),
          numberLast4: dto.number.slice(-4),
          nameOnDoc: dto.nameOnDoc.trim(),
          dob: new Date(dto.dob),
          frontFileKey: dto.frontFileKey,
          backFileKey: dto.backFileKey,
          status: 'pending',
          submittedAt: new Date(),
        },
        session,
      );
      await this.outbox.add(session, {
        type: USER_KYC_SUBMITTED,
        aggregateId: new Types.ObjectId(userId),
        payload: { userId },
      });
      return user;
    });
    return toPublicUser(updated as UserRecord);
  }

  /** Called by admin-service through the internal API. */
  async reviewKyc(userId: string, decision: 'verified' | 'rejected', reason?: string) {
    if (decision === 'rejected' && !reason) {
      throw new DomainError('REASON_REQUIRED', 'Give a reason when rejecting', HttpStatus.BAD_REQUEST);
    }
    const user = await this.users.reviewKyc(userId, decision, reason);
    if (!user) throw new DomainError('KYC_NOT_PENDING', 'There is no pending KYC for this user', HttpStatus.CONFLICT);
    return toPublicUser(user);
  }

  async kycQueue(status: 'pending' | 'verified' | 'rejected', after?: string) {
    const rows = await this.users.listByKycStatus(status, 50, after);
    return { data: rows.map(toPublicUser), next: rows.length === 50 ? rows[rows.length - 1]._id.toString() : null };
  }
}
