import { Injectable } from '@nestjs/common';
import { GatewayClient, KycStatus } from '../../../clients/gateway.client';
import { AuditService } from '../../audit/services/audit.service';

/** Owner identity checks (D8). The decision is stored in the gateway; we keep the audit trail. */
@Injectable()
export class KycReviewService {
  constructor(
    private readonly gateway: GatewayClient,
    private readonly audit: AuditService,
  ) {}

  queue(status: KycStatus = 'pending', after?: string) {
    return this.gateway.kycQueue(status, after);
  }

  get(userId: string) {
    return this.gateway.getUser(userId);
  }

  async verify(adminId: string, userId: string) {
    const user = await this.gateway.reviewKyc(userId, 'verified');
    await this.audit.record(adminId, 'kyc.verified', 'user', userId);
    return user;
  }

  async reject(adminId: string, userId: string, reason: string) {
    const user = await this.gateway.reviewKyc(userId, 'rejected', reason);
    await this.audit.record(adminId, 'kyc.rejected', 'user', userId, { reason });
    return user;
  }
}
