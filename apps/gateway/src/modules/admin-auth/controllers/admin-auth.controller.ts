import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ENV, Public } from '@halkhata/server-core';
import type { GatewayEnv } from '../../../config/env';
import { AdminLoginDto } from '../../auth/dto';
import { clientInfo, RefreshCookie } from '../../auth/controllers/refresh-cookie';
import { AdminAuthService } from '../services/admin-auth.service';

/** Admin login lives in the gateway (all logins do). Other /v1/admin/* routes go to admin-service. */
@ApiTags('Admin auth')
@Controller('v1/admin/auth')
@Public()
export class AdminAuthController {
  private readonly cookie: RefreshCookie;

  constructor(
    private readonly auth: AdminAuthService,
    @Inject(ENV) env: GatewayEnv,
  ) {
    this.cookie = new RefreshCookie('hk_admin_rt', '/v1/admin/auth', env.NODE_ENV === 'production');
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: AdminLoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { admin, tokens } = await this.auth.login(dto, clientInfo(req));
    return { admin, ...this.cookie.send(res, tokens) };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      return this.cookie.send(res, await this.auth.refresh(this.cookie.read(req), clientInfo(req)));
    } catch (e) {
      this.cookie.clear(res);
      throw e;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(this.cookie.read(req));
    this.cookie.clear(res);
  }
}
