import type { ShopRecord } from './repositories/shop.repository';

export function toShopSummary(shop: Pick<ShopRecord, '_id' | 'name' | 'slug' | 'status'>) {
  return { id: shop._id.toString(), name: shop.name, slug: shop.slug, status: shop.status };
}

export function toShopDetail(shop: ShopRecord) {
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

/** What the platform admin sees in lists. */
export function toAdminShopView(shop: ShopRecord) {
  return {
    ...toShopDetail(shop),
    ownerUserId: shop.ownerUserId.toString(),
    verification: shop.verification ?? { status: 'pending' },
    createdAt: shop.createdAt ?? null,
  };
}
