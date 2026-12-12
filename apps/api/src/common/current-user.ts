import { createParamDecorator } from '@nestjs/common';
import { requestContext } from './request-context';
import { UnauthorizedError } from './errors';

/** Injects the logged-in user's id: `@CurrentUserId() userId: string`. */
export const CurrentUserId = createParamDecorator((): string => {
  const userId = requestContext.get()?.userId;
  if (!userId) throw new UnauthorizedError();
  return userId;
});
