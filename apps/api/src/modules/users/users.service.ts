import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { FieldCipher } from '../../common/crypto';
import { ConflictError, NotFoundError } from '../../common/errors';
import { SubmitKycDto, UpdateProfileDto } from './dto';
import { User, UserDocument } from './user.schema';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly cipher: FieldCipher,
  ) {}

  async getById(userId: string): Promise<UserDocument> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError('User');
    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<UserDocument> {
    const user = await this.getById(userId);
    if (dto.name !== undefined) user.name = dto.name.trim();
    if (dto.locale !== undefined) user.locale = dto.locale;
    return user.save();
  }

  /**
   * Stores identity details for review. The number is encrypted; only the last 4 digits
   * are kept readable. A verified KYC can't be overwritten by the user.
   */
  async submitKyc(userId: string, dto: SubmitKycDto): Promise<UserDocument> {
    const user = await this.getById(userId);
    if (user.kyc?.status === 'verified') {
      throw new ConflictError('KYC_ALREADY_VERIFIED', 'Your identity is already verified');
    }
    user.kyc = {
      docType: dto.docType,
      numberEnc: this.cipher.encrypt(dto.number),
      numberLast4: dto.number.slice(-4),
      nameOnDoc: dto.nameOnDoc.trim(),
      dob: new Date(dto.dob),
      frontFileKey: dto.frontFileKey,
      backFileKey: dto.backFileKey,
      status: 'pending',
      submittedAt: new Date(),
    };
    return user.save();
  }

  /** True when the user may own a shop: KYC submitted (pending or verified). */
  canOwnShop(user: UserDocument): boolean {
    return user.kyc?.status === 'pending' || user.kyc?.status === 'verified';
  }
}
