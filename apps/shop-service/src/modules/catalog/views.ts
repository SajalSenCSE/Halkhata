import type { ProductRecord } from './repositories/product.repository';

export function productView(p: ProductRecord) {
  return {
    id: p._id.toString(),
    name: p.name,
    nameBn: p.nameBn ?? null,
    categoryId: p.categoryId?.toString() ?? null,
    unit: p.unit,
    price: p.price,
    sku: p.sku ?? null,
    barcode: p.barcode ?? null,
    archived: Boolean(p.archivedAt),
    priceHistory: p.priceHistory ?? [],
  };
}
