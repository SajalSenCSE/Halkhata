import { Inject, Injectable } from '@nestjs/common';
import { ENV, InternalHttpClient } from '@halkhata/server-core';
import type { ShopEnv } from '../config/env';

/** The part of a gateway user that shop-service needs. */
export interface GatewayUser {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: 'active' | 'disabled';
  kyc: { status: 'none' | 'pending' | 'verified' | 'rejected' };
}

/** Calls the gateway's internal API (identity data lives in the gateway database). */
@Injectable()
export class GatewayClient extends InternalHttpClient {
  constructor(@Inject(ENV) env: ShopEnv) {
    super(env.GATEWAY_URL, env.INTERNAL_SERVICE_TOKEN);
  }

  getUser(userId: string): Promise<GatewayUser> {
    return this.request('GET', `/internal/users/${userId}`);
  }
}
