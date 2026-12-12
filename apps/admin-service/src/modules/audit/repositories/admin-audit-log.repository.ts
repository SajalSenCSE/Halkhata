import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { keyset } from '@halkhata/server-core';
import { AdminAuditLog } from '../schemas/admin-audit-log.schema';

export type AdminAuditLogRecord = AdminAuditLog & { _id: Types.ObjectId };

@Injectable()
export class AdminAuditLogRepository {
  constructor(@InjectModel(AdminAuditLog.name) private readonly model: Model<AdminAuditLog>) {}

  async append(entry: Omit<AdminAuditLog, 'createdAt'>): Promise<void> {
    await this.model.create(entry);
  }

  list(f: { targetType?: 'user' | 'shop'; targetId?: Types.ObjectId; cursor?: string; limit: number }) {
    const { filter: cursorFilter, sort } = keyset('createdAt', -1, f.cursor);
    const filter: Record<string, unknown> = {};
    if (f.targetType) filter.targetType = f.targetType;
    if (f.targetId) filter.targetId = f.targetId;
    return this.model
      .find(f.cursor ? { ...filter, $and: [cursorFilter] } : filter)
      .sort(sort)
      .limit(f.limit + 1)
      .lean<AdminAuditLogRecord[]>()
      .exec();
  }
}
