import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { randomBytes } from 'node:crypto';
import { SHOP_EVENTS } from '@halkhata/shared';
import { DomainError, NotFoundError, requestContext, withTransaction } from '@halkhata/server-core';
import { GatewayClient } from '../../../clients/gateway.client';
import { OutboxRepository } from '../../events/shop-outbox';
import { CreateShopDto, UpdateShopDto } from '../dto';
import { ShopMemberRepository } from '../repositories/shop-member.repository';
import { ShopRecord, ShopRepository } from '../repositories/shop.repository';
import { toShopSummary } from '../views';

@Injectable()
export class ShopsService {
  constructor(
    private readonly shops: ShopRepository,
    private readonly members: ShopMemberRepository,
    private readonly outbox: OutboxRepository,
    private readonly gateway: GatewayClient,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /**
   * Creates the shop and its owner membership atomically. The owner's identity
   * document must be submitted first (D8); that is checked with the gateway, which owns users.
   */
  async create(userId: Types.ObjectId, dto: CreateShopDto): Promise<ShopRecord> {
    const user = await this.gateway.getUser(userId.toString());
    if (user.kyc.status !== 'pending' && user.kyc.status !== 'verified') {
      throw new DomainError('KYC_REQUIRED', 'Submit your NID or birth certificate before creating a shop');
    }

    return withTransaction(this.connection, async (session) => {
      const shopId = new Types.ObjectId();
      // The new shop is the tenant for the writes below.
      requestContext.set({ shopId: shopId.toString() });
      const shop = await this.shops.create(session, {
        _id: shopId,
        name: dto.name.trim(),
        slug: makeSlug(dto.name),
        phone: dto.phone ?? user.phone ?? undefined,
        email: dto.email ?? user.email ?? undefined,
        address: dto.address,
        businessType: dto.businessType,
        documents: dto.documents ?? {},
        ownerUserId: userId,
      });
      await this.members.create(session, { shopId, userId, role: 'owner' });
      await this.outbox.add(session, {
        type: SHOP_EVENTS.shopCreated,
        shopId,
        aggregateId: shopId,
        payload: { shopId: shopId.toString(), name: shop.name, ownerUserId: userId.toString() },
      });
      return shop;
    });
  }

  async listForUser(userId: Types.ObjectId) {
    const memberships = await this.members.listActiveForUser(userId);
    if (memberships.length === 0) return [];
    const shops = await this.shops.findByIds(memberships.map((m) => m.shopId));
    const roleByShop = new Map(memberships.map((m) => [m.shopId.toString(), m.role]));
    return shops.map((s) => ({ ...toShopSummary(s), role: roleByShop.get(s._id.toString()) }));
  }

  async get(shopId: Types.ObjectId): Promise<ShopRecord> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new NotFoundError('Shop');
    return shop;
  }

  async update(shopId: Types.ObjectId, dto: UpdateShopDto): Promise<ShopRecord> {
    const set: Record<string, unknown> = {};
    if (dto.name !== undefined) set.name = dto.name.trim();
    if (dto.address !== undefined) set.address = dto.address;
    if (dto.businessType !== undefined) set.businessType = dto.businessType;
    for (const [key, value] of Object.entries(dto.documents ?? {})) {
      if (value !== undefined) set[`documents.${key}`] = value;
    }
    for (const [key, value] of Object.entries(dto.settings ?? {})) {
      if (value !== undefined) set[`settings.${key}`] = value;
    }
    // TODO(Phase 2): write an audit_logs entry for settings changes.
    const shop = Object.keys(set).length ? await this.shops.update(shopId, set) : await this.shops.findById(shopId);
    if (!shop) throw new NotFoundError('Shop');
    return shop;
  }
}

/** "Rahim Store" → "rahim-store-k3f9ad". Bangla-only names get just the random part. */
function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = randomBytes(4).toString('hex').slice(0, 6);
  return base ? `${base}-${suffix}` : `shop-${suffix}`;
}
