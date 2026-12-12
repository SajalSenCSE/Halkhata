import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PlatformAdmin } from '../schemas/platform-admin.schema';

@Injectable()
export class PlatformAdminRepository {
  constructor(@InjectModel(PlatformAdmin.name) private readonly model: Model<PlatformAdmin>) {}

  findByEmailWithPassword(email: string) {
    return this.model.findOne({ email }).select('+passwordHash').lean();
  }

  findById(id: string | Types.ObjectId) {
    return this.model.findById(id).lean();
  }

  async create(data: Pick<PlatformAdmin, 'email' | 'passwordHash' | 'name' | 'role'>) {
    const doc = await this.model.create(data);
    return doc.toObject();
  }

  async touchLogin(id: Types.ObjectId): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { lastLoginAt: new Date() } });
  }
}
