import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { DEFAULT_LIMIT, requestContext, toPage } from '@halkhata/server-core';
import { AdminAuditLogRecord, AdminAuditLogRepository } from '../repositories/admin-audit-log.repository';

@Injectable()
export class AuditService {
  constructor(private readonly logs: AdminAuditLogRepository) {}

  record(adminId: string, action: string, targetType: 'user' | 'shop', targetId: string, details?: Record<string, unknown>) {
    return this.logs.append({
      adminId: new Types.ObjectId(adminId),
      action,
      targetType,
      targetId: new Types.ObjectId(targetId),
      details,
      requestId: requestContext.get()?.requestId,
    });
  }

  async list(query: { targetType?: 'user' | 'shop'; targetId?: string; cursor?: string; limit?: number }) {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.logs.list({
      targetType: query.targetType,
      targetId: query.targetId ? new Types.ObjectId(query.targetId) : undefined,
      cursor: query.cursor,
      limit,
    });
    return toPage(rows, limit, 'createdAt', auditView);
  }
}

function auditView(r: AdminAuditLogRecord) {
  return {
    id: r._id.toString(),
    adminId: r.adminId.toString(),
    action: r.action,
    targetType: r.targetType,
    targetId: r.targetId.toString(),
    details: r.details ?? null,
    at: r.createdAt,
  };
}
