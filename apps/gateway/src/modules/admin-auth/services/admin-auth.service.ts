import { Injectable } from '@nestjs/common';
import { hashPassword, randomToken, UnauthorizedError, verifyPassword } from '@halkhata/server-core';
import { TokenService } from '../../auth/services/token.service';
import { AdminLoginDto } from '../../auth/dto';
import { PlatformAdminRepository } from '../repositories/platform-admin.repository';

interface ClientInfo {
  ip: string;
  userAgent?: string;
}

/** Login for SaaS staff. Their tokens carry typ "admin" and only admin-service accepts them. */
@Injectable()
export class AdminAuthService {
  private readonly dummyHash = hashPassword(randomToken());

  constructor(
    private readonly admins: PlatformAdminRepository,
    private readonly tokens: TokenService,
  ) {}

  async login(dto: AdminLoginDto, client: ClientInfo) {
    const admin = await this.admins.findByEmailWithPassword(dto.email.toLowerCase());
    const ok = await verifyPassword(dto.password, admin?.passwordHash ?? (await this.dummyHash));
    if (!admin || !ok || admin.status !== 'active') {
      throw new UnauthorizedError('INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    await this.admins.touchLogin(admin._id);
    const tokens = await this.tokens.startSession(admin._id, 'admin', client);
    return { admin: { id: admin._id.toString(), name: admin.name, email: admin.email, role: admin.role }, tokens };
  }

  async refresh(refreshToken: string | undefined, client: ClientInfo) {
    const { subjectId, tokens } = await this.tokens.rotate(refreshToken, 'admin', client);
    const admin = await this.admins.findById(subjectId);
    if (!admin || admin.status !== 'active') {
      await this.tokens.revokeAll(subjectId);
      throw new UnauthorizedError('ACCOUNT_DISABLED', 'This account is disabled');
    }
    return tokens;
  }

  logout(refreshToken: string | undefined) {
    return this.tokens.revoke(refreshToken);
  }

  /** Used by the create-admin script. */
  async create(email: string, password: string, name: string) {
    const admin = await this.admins.create({
      email: email.toLowerCase(),
      passwordHash: await hashPassword(password),
      name,
      role: 'super',
    });
    return { id: admin._id.toString(), email: admin.email };
  }
}
