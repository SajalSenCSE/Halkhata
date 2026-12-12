/** Roles inside a shop (docs/ARCHITECTURE.md §17). v1 enables only OWNER. */
export const SHOP_ROLES = ['owner', 'manager', 'staff'] as const;
export type ShopRole = (typeof SHOP_ROLES)[number];

/** Fine-grained permissions checked by the API. */
export const SHOP_PERMISSIONS = [
  'shop.settings.manage',
  'shop.members.manage',
  'shop.billing.manage',
  'customers.read',
  'customers.write',
  'products.read',
  'products.write',
  'invoices.create',
  'invoices.edit',
  'invoices.void',
  'payments.record',
  'ledger.adjust',
  'disputes.resolve',
  'reports.read',
] as const;
export type ShopPermission = (typeof SHOP_PERMISSIONS)[number];

/** Default permissions per role. The owner can grant staff extra permissions later (v1.1). */
export const ROLE_PERMISSIONS: Readonly<Record<ShopRole, readonly ShopPermission[]>> = {
  owner: SHOP_PERMISSIONS,
  manager: SHOP_PERMISSIONS.filter(
    (p) => !['shop.settings.manage', 'shop.members.manage', 'shop.billing.manage'].includes(p),
  ),
  staff: [
    'customers.read',
    'customers.write',
    'products.read',
    'invoices.create',
    'payments.record',
  ],
};

export function roleHasPermission(
  role: ShopRole,
  permission: ShopPermission,
  extraGrants: readonly ShopPermission[] = [],
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission) || extraGrants.includes(permission);
}
