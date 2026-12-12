import type { CookieOptions, Request, Response } from 'express';
import type { IssuedTokens } from '../services/token.service';

/**
 * The refresh token travels only in an httpOnly cookie scoped to its auth path, so
 * page scripts can never read it. The short-lived access token goes in the body and
 * the frontend keeps it in memory.
 */
export class RefreshCookie {
  constructor(
    private readonly name: string,
    private readonly path: string,
    private readonly secure: boolean,
  ) {}

  read(req: Request): string | undefined {
    return (req.cookies as Record<string, string> | undefined)?.[this.name];
  }

  send(res: Response, tokens: IssuedTokens) {
    res.cookie(this.name, tokens.refreshToken, { ...this.options(), expires: tokens.refreshExpiresAt });
    return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
  }

  clear(res: Response): void {
    res.clearCookie(this.name, this.options());
  }

  private options(): CookieOptions {
    return { httpOnly: true, secure: this.secure, sameSite: 'strict', path: this.path };
  }
}

export function clientInfo(req: Request) {
  return { ip: req.ip ?? 'unknown', userAgent: req.headers['user-agent'] };
}
