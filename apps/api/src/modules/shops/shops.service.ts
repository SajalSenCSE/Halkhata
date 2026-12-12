import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { randomBytes } from 'node:crypto';
import { DomainError, NotFoundError } from '../../common/errors';
import { requestContext } from '../../common/request-context';
import { withTransaction } from '../../database/transaction';
import { UsersService } from '../users/users.service';
import { CreateShopDto, UpdateShopDto } from './dto';
import { Shop, ShopDoc } from './shop.schema';
import { ShopMember } from './shop-member.schema';

@Injectable()
export class ShopsService {
  constructor(
    @InjectModel(Shop.name) private readonly shops: Model<Shop>,
    @InjectModel(ShopMember.name) private readonly members: Model<ShopMember>,
    @InjectConnection() private readonly connection: Connection,
    private readonly users: UsersService,
  ) {}

  /** Creates the shop and its owner membership atomically. Requires submitted KYC (D8). */
  async create(userId: string, dto: CreateShopDto): Promise<ShopDoc> {
    const user = await this.users.getById(userId);
    if (!this.users.canOwnShop(user)) {
      throw new DomainError(
        'KYC_REQUIRED',
        'Submit your NID or birth certificate before creating a shop',
      );
    }

    return withTransaction(this.connection, async (session) => {
      const shopId = new Types.ObjectId();
      // The new shop is the tenant for the writes below.
      requestContext.set({ shopId: shopId.toString() });
      const [shop] = await this.shops.create(
        [
          {
            _id: shopId,
            name: dto.name.trim(),
            slug: makeSlug(dto.name),
            phone: dto.phone ?? user.phone,
            email: dto.email ?? user.email,
            address: dto.address,
            businessType: dto.businessType,
            documents: dto.documents ?? {},
            ownerUserId: user._id,
          },
        ],
        { session },
      );
      await this.members.create(
        [{ shopId, userId: user._id, role: 'owner' }],
        { session },
      );
      return shop;
    });
  }

  /** Shops the user belongs to. A deliberate cross-tenant read, scoped by userId instead. */
  async listForUser(userId: string) {
    const memberships = await this.members
      .find({ userId: new Types.ObjectId(userId), status: 'active' })
      .setOptions({ crossTenant: true })
      .lean();
    if (memberships.length === 0) return [];
    const shops = await this.shops
      .find({ _id: { $in: memberships.map((m) => m.shopId) } })
      .lean();
    const roleByShop = new Map(memberships.map((m) => [m.shopId.toString(), m.role]));
    return shops.map((s) => ({ ...toShopSummary(s), role: roleByShop.get(s._id.toString()) }));
  }

  async get(shopId: string): Promise<ShopDoc> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new NotFoundError('Shop');
    return shop;
  }

  async update(shopId: string, dto: UpdateShopDto): Promise<ShopDoc> {
    const shop = await this.get(shopId);
    if (dto.name !== undefined) shop.name = dto.name.trim();
    if (dto.address !== undefined) shop.set('address', dto.address);
    if (dto.businessType !== undefined) shop.businessType = dto.businessType;
    if (dto.documents !== undefined) {
      shop.set('documents', { ...shop.documents, ...dto.documents });
    }
    if (dto.settings !== undefined) {
      for (const [key, value] of Object.entries(dto.settings)) {
        if (value !== undefined) shop.set(`settings.${key}`, value);
      }
    }
    // TODO(Phase 2): write an audit_logs entry for settings changes.
    return shop.save();
  }
}

export function toShopSummary(shop: Pick<Shop, 'name' | 'slug' | 'status'> & { _id: Types.ObjectId }) {
  return { id: shop._id.toString(), name: shop.name, slug: shop.slug, status: shop.status };
}

export function toShopDetail(shop: ShopDoc) {
  return {
    ...toShopSummary(shop),
    phone: shop.phone ?? null,
    email: shop.email ?? null,
    address: shop.address,
    businessType: shop.businessType ?? null,
    documents: {
      tradeLicense: shop.documents?.tradeLicense?.number ? { number: shop.documents.tradeLicense.number } : null,
      tin: shop.documents?.tin?.number ? { number: shop.documents.tin.number } : null,
    },
    verification: { status: shop.verification?.status ?? 'pending' },
    settings: shop.settings,
    smsCredits: shop.smsCredits,
  };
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
