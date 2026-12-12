import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { isValidObjectId, Types } from 'mongoose';
import { ROLE_PERMISSIONS, roleHasPermission, type ShopPermission } from '@halkhata/shared';
import { ForbiddenError, NotFoundError, requestContext, UnauthorizedError } from '@halkhata/server-core';
import { ShopMemberRepository } from '../repositories/shop-member.repository';

export const REQUIRED_PERMISSION = 'requiredShopPermission';
/** Requires the caller to be an active member of :shopId with this permission. */
export const RequireShopPermission = (permission: ShopPermission) => SetMetadata(REQUIRED_PERMISSION, permission);

/**
 * Tenant gate for every /v1/shops/:shopId/... route (docs/ARCHITECTURE.md §10, layers 1–2).
 * - Not a member (or bad id) → 404, so callers can't discover which shops exist.
 * - Member without the permission → 403.
 * On success the shop becomes the request's tenant, which the Mongoose tenant plugin enforces.
 */
@Injectable()
export class ShopAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly members: ShopMemberRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const userId = requestContext.get()?.userId;
    if (!userId) throw new UnauthorizedError();

    const shopId = req.params.shopId;
    if (typeof shopId !== 'string' || !isValidObjectId(shopId)) throw new NotFoundError('Shop');

    // TODO(Phase 6): cache membership in Redis for 5 minutes, busted on member change.
    const member = await this.members.findActive(new Types.ObjectId(shopId), new Types.ObjectId(userId));
    if (!member) throw new NotFoundError('Shop');

    const permission = this.reflector.getAllAndOverride<ShopPermission | undefined>(REQUIRED_PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (permission && !roleHasPermission(member.role, permission, member.extraPermissions)) {
      throw new ForbiddenError();
    }

    requestContext.set({
      shopId,
      shopRole: member.role,
      shopPermissions: [...ROLE_PERMISSIONS[member.role], ...member.extraPermissions],
    });
    return true;
  }
}
