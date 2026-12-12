import { Inject, Injectable } from '@nestjs/common';
import { ENV, InternalHttpClient } from '@halkhata/server-core';
import type { AdminEnv } from '../config/env';
import { qs } from './query-string';

export type KycStatus = 'pending' | 'verified' | 'rejected';

/** Identity and KYC data live in the gateway; admin-service reviews it through this client. */
@Injectable()
export class GatewayClient extends InternalHttpClient {
  constructor(@Inject(ENV) env: AdminEnv) {
    super(env.GATEWAY_URL, env.INTERNAL_SERVICE_TOKEN);
  }

  kycQueue(status: KycStatus, after?: string): Promise<unknown> {
    return this.request('GET', `/internal/users/kyc-queue?${qs({ status, after })}`);
  }

  getUser(userId: string): Promise<unknown> {
    return this.request('GET', `/internal/users/${userId}`);
  }

  reviewKyc(userId: string, decision: 'verified' | 'rejected', reason?: string): Promise<unknown> {
    return this.request('POST', `/internal/users/${userId}/kyc-review`, { decision, reason });
  }
}
