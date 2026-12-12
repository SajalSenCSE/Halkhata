import { ClientSession, Model, Types } from 'mongoose';
import { Shop } from '../shops/shop.schema';

/**
 * Next per-shop document number, e.g. "INV-000123", "OB-000124", "RCP-000045".
 * The $inc runs inside the caller's transaction, so numbers are never reused, and
 * a rolled-back transaction rolls the counter back too (no gaps from failures).
 */
export async function nextNumber(
  shops: Model<Shop>,
  session: ClientSession,
  shopId: Types.ObjectId,
  counter: 'invoiceSeq' | 'receiptSeq',
  prefix: string,
): Promise<string> {
  const shop = await shops
    .findOneAndUpdate(
      { _id: shopId },
      { $inc: { [counter]: 1 } },
      { session, returnDocument: 'after', projection: { [counter]: 1 } },
    )
    .lean();
  if (!shop) throw new Error('Shop not found while numbering');
  return `${prefix}-${String(shop[counter]).padStart(6, '0')}`;
}
