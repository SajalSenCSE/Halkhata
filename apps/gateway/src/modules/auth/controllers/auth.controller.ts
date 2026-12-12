import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ENV, Public } from '@halkhata/server-core';
import type { GatewayEnv } from '../../../config/env';
import { LoginDto, RegisterDto, RequestOtpDto, ResetPasswordDto } from '../dto';
import { AuthService } from '../services/auth.service';
import { clientInfo, RefreshCookie } from './refresh-cookie';

@ApiTags('Auth')
@Controller('v1/auth')
@Public()
export class AuthController {
  private readonly cookie: RefreshCookie;

  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) env: GatewayEnv,
  ) {
    this.cookie = new RefreshCookie('hk_rt', '/v1/auth', env.NODE_ENV === 'production');
  }

  @Post('otp/request')
  @HttpCode(200)
  requestOtp(@Body() dto: RequestOtpDto, @Req() req: Request) {
    return this.auth.requestOtp(dto, req.ip ?? 'unknown');
  }

  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, tokens } = await this.auth.register(dto, clientInfo(req));
    return { user, ...this.cookie.send(res, tokens) };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, tokens } = await this.auth.login(dto, clientInfo(req));
    return { user, ...this.cookie.send(res, tokens) };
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

  @Post('password/reset')
  @HttpCode(204)
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.auth.resetPassword(dto);
  }
}
