import { Types } from 'mongoose';
import { requestContext } from './request-context';
import { UnauthorizedError } from './errors';

/** The current request's shop, set by ShopAccessGuard. Throws if called outside a shop route. */
export function currentShopId(): Types.ObjectId {
  const shopId = requestContext.get()?.shopId;
  if (!shopId) throw new Error('No shop in request context: is ShopAccessGuard applied?');
  return new Types.ObjectId(shopId);
}

/** The logged-in user, set by AuthGuard. */
export function currentUserId(): Types.ObjectId {
  const userId = requestContext.get()?.userId;
  if (!userId) throw new UnauthorizedError();
  return new Types.ObjectId(userId);
}
