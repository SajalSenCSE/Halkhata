import mongoose, { Schema, Types } from 'mongoose';
import { requestContext } from '../common/request-context';
import { TenantIsolationError, tenantScopedPlugin } from './tenant.plugin';

/**
 * The plugin's hooks run before any query reaches MongoDB, so these tests need no
 * database: a rejected query throws TenantIsolationError; an allowed one gets past the
 * hook and then fails only because there is no connection (bufferCommands is off).
 */
const schema = new Schema({ shopId: { type: Schema.Types.ObjectId, required: true }, name: String });
schema.plugin(tenantScopedPlugin);
schema.set('bufferCommands', false);
const Thing = mongoose.model('TenantPluginTestThing', schema);

const shopA = new Types.ObjectId();
const shopB = new Types.ObjectId();

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (e) {
    return e;
  }
}

describe('tenantScopedPlugin', () => {
  it('rejects a query with no shopId filter', async () => {
    expect(await errorOf(Thing.find({ name: 'x' }).exec())).toBeInstanceOf(TenantIsolationError);
  });

  it('rejects operator filters on shopId', async () => {
    const err = await errorOf(Thing.find({ shopId: { $in: [shopA, shopB] } }).exec());
    expect(err).toBeInstanceOf(TenantIsolationError);
  });

  it('allows a query filtered by a single shopId', async () => {
    const err = await errorOf(Thing.find({ shopId: shopA }).exec());
    expect(err).not.toBeInstanceOf(TenantIsolationError);
  });

  it("rejects a query for another shop inside a shop's request context", async () => {
    const err = await requestContext.run({ requestId: 't', shopId: shopA.toString() }, () =>
      errorOf(Thing.findOne({ shopId: shopB }).exec()),
    );
    expect(err).toBeInstanceOf(TenantIsolationError);
  });

  it('rejects updates and deletes without shopId', async () => {
    expect(await errorOf(Thing.updateMany({}, { name: 'y' }).exec())).toBeInstanceOf(TenantIsolationError);
    expect(await errorOf(Thing.deleteMany({}).exec())).toBeInstanceOf(TenantIsolationError);
  });

  it('rejects an aggregate whose first stage does not match shopId', async () => {
    const err = await errorOf(Thing.aggregate([{ $match: { name: 'x' } }]).exec());
    expect(err).toBeInstanceOf(TenantIsolationError);
  });

  it('allows an explicit cross-tenant query', async () => {
    const err = await errorOf(Thing.find({ name: 'x' }).setOptions({ crossTenant: true }).exec());
    expect(err).not.toBeInstanceOf(TenantIsolationError);
  });

  it('rejects inserting a document for another shop', async () => {
    const err = await requestContext.run({ requestId: 't', shopId: shopA.toString() }, () =>
      errorOf(new Thing({ shopId: shopB, name: 'x' }).validate()),
    );
    expect(err).toBeInstanceOf(TenantIsolationError);
  });
});
