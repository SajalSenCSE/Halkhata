import type { Aggregate, Query, Schema } from 'mongoose';
import { requestContext } from '../common/request-context';

/**
 * Safety net for multi-tenant isolation (docs/ARCHITECTURE.md §10, layer 4).
 *
 * Attach to every schema that holds shop data. Any query on that collection must
 * filter by `shopId`; if the request is running inside a shop context, the shopId
 * must equal that shop. Otherwise the query THROWS — a missing filter is a bug that
 * could leak one shop's data to another, so we fail loudly instead of guessing.
 *
 * Legitimate cross-shop reads (e.g. "list the shops I belong to", admin reports,
 * workers) must opt out explicitly: `Model.find(...).setOptions({ crossTenant: true })`.
 */
export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(`Tenant isolation violation: ${message}`);
    this.name = 'TenantIsolationError';
  }
}

const QUERY_OPS = [
  'find',
  'findOne',
  'countDocuments',
  'distinct',
  'updateOne',
  'updateMany',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
] as const;

export function tenantScopedPlugin(schema: Schema): void {
  if (!schema.path('shopId')) {
    throw new Error('tenantScopedPlugin requires the schema to have a shopId path');
  }

  for (const op of QUERY_OPS) {
    schema.pre(op, function (this: Query<unknown, unknown>) {
      if (this.getOptions().crossTenant) return;
      assertShopFilter(this.getFilter().shopId, `${this.model.modelName}.${op}`);
    });
  }

  schema.pre('aggregate', function (this: Aggregate<unknown>) {
    if (this.options.crossTenant) return;
    const first = this.pipeline()[0] as { $match?: { shopId?: unknown } } | undefined;
    assertShopFilter(first?.$match?.shopId, 'aggregate (first stage must $match shopId)');
  });

  // Documents being inserted must belong to the current shop.
  schema.pre('validate', function () {
    const ctxShop = requestContext.get()?.shopId;
    const docShop: unknown = this.get('shopId');
    if (!docShop) throw new TenantIsolationError('document has no shopId');
    if (ctxShop && String(docShop) !== ctxShop) {
      throw new TenantIsolationError('document shopId differs from the current shop');
    }
  });
}

function assertShopFilter(filterShopId: unknown, where: string): void {
  if (filterShopId === undefined || filterShopId === null) {
    throw new TenantIsolationError(`${where} has no shopId filter`);
  }
  if (typeof filterShopId === 'object' && !isObjectIdLike(filterShopId)) {
    // Operators like {$in: [...]} or {$ne: x} are not allowed on shopId: one query, one shop.
    throw new TenantIsolationError(`${where} must filter shopId by a single value`);
  }
  const ctxShop = requestContext.get()?.shopId;
  if (ctxShop && String(filterShopId) !== ctxShop) {
    throw new TenantIsolationError(`${where} targets a different shop than the request`);
  }
}

function isObjectIdLike(value: object): boolean {
  return (value as { _bsontype?: string })._bsontype === 'ObjectId';
}
