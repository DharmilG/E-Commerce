import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';
import * as argon2 from 'argon2';
import { randomBytes, createHash } from 'node:crypto';
import { RegisterDTO } from './dto/register.dto.js';
import { LoginDTO } from './dto/login.dto.js';
import { RefreshDTO } from './dto/refresh.dto.js';
import { ForgotPasswordDTO } from './dto/forgot-password.dto.js';
import { ResetPasswordDTO } from './dto/reset-password.dto.js';
import { UpdateProfileDTO } from './dto/update-profile.dto.js';
import { ChangePasswordDTO } from './dto/change-password.dto.js';
import { CreateAddressDTO } from './dto/create-address.dto.js';
import { UpdateAddressDTO } from './dto/update-address.dto.js';
import { ListUsersQueryDTO } from './dto/list-users-query.dto.js';
import { CreateRoleDTO } from './dto/create-role.dto.js';
import { getPool } from '../db/pool.js';
import {
  createUser,
  findRoleBySlug,
  assignUserRole,
  findUserByEmail,
  findUserById,
  updateUserProfile,
  updateUserPassword,
  updateUserStatus as updateUserStatusQuery,
  listUsers as listUsersQuery,
  getAllRoles,
  createRole as createRoleQuery,
  findRolesBySlugs,
  replaceUserRoles,
  getUserRoleSlugs,
} from '../db/queries/users.sql.js';
import {
  createRefreshToken,
  findRefreshTokenByHash,
  revokeRefreshToken,
  revokeTokenFamily,
  findActiveFamilyToken,
  revokeAllUserTokens,
  createPasswordResetToken,
  revokeUnusedPasswordResetTokens,
  findPasswordResetTokenByHash,
  consumePasswordResetToken,
} from '../db/queries/tokens.sql.js';
import {
  getUserAddresses,
  findAddressByIdAndUser,
  unsetDefaultAddress,
  createAddress as createAddressQuery,
  updateAddress as updateAddressQuery,
  deleteAddress as deleteAddressQuery,
} from '../db/queries/addresses.sql.js';
import { JwtService } from '@nestjs/jwt';
import { AuthOutbox } from '../outbox/auth-outbox.js';
import { PASSWORD_RESET_TOKEN_TTL_MS } from './auth.constants.js';
import { PasswordResetTokenRow } from '../db/rows.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly outbox: AuthOutbox,
  ) {}

  async register(dto: RegisterDTO) {
    const userId = uuidv7();
    const passwordhash = await argon2.hash(dto.password);
    const client = await getPool().connect();
    let transactionStarted = false;

    try {
      await client.query('BEGIN');
      transactionStarted = true;

      const user = await createUser(client, {
        id: userId,
        email: dto.email,
        passwordHash: passwordhash,
        firstName: dto.firstName,
        lastName: dto.lastName,
      });

      const role = await findRoleBySlug(client, { slug: 'customer' });
      if (!role) {
        await client.query('ROLLBACK');
        transactionStarted = false;
        throw new Error('Customer role not found! Please Contact administrator.');
      }

      await assignUserRole(client, {
        userId: user.id,
        roleId: role.id,
      });

      // Same transaction as the user row: a validation failure here rolls the
      // account back too, which is what makes "one registration, one event" true.
      await this.outbox.recordUserRegistered(client, user);

      await client.query('COMMIT');
      transactionStarted = false;

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
        },
      };
    } catch (error: any) {
      if (transactionStarted) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError: any) {
          console.error('Failed to rollback transaction:', rollbackError.message);
        }
        transactionStarted = false;
      }
      if (error.code === '23505') {
        throw new ConflictException('Email already exists');
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async login(dto: LoginDTO) {
    const client = await getPool().connect();
    try {
      const user = await findUserByEmail(client, { email: dto.email });
      if (!user) {
        throw new UnauthorizedException('Invalid email or password');
      }

      if (user.status !== 'active') {
        throw new UnauthorizedException({
          code: 'ACCOUNT_DISABLED',
          message: 'Account is disabled',
        });
      }

      const validPassword = await argon2.verify(user.password_hash, dto.password);
      if (!validPassword) {
        throw new UnauthorizedException('Invalid email or password');
      }

      const roles = await getUserRoleSlugs(client, { userId: user.id });

      const accessToken = await this.jwtService.signAsync({
        sub: user.id,
        email: user.email,
        roles,
      });

      const rawRefreshToken = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(rawRefreshToken).digest('hex');
      const tokenId = uuidv7();
      const familyId = uuidv7();
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

      await createRefreshToken(client, {
        id: tokenId,
        userId: user.id,
        familyId,
        tokenHash,
        expiresAt,
      });

      await client.query(
        'UPDATE auth.users SET last_login_at = now() WHERE id = $1',
        [user.id],
      );

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          roles,
        },
        accessToken,
        refreshToken: rawRefreshToken,
      };
    } finally {
      client.release();
    }
  }

  async refresh(dto: RefreshDTO) {
    const tokenHash = createHash('sha256').update(dto.refreshToken).digest('hex');
    const client = await getPool().connect();

    try {
      const token = await findRefreshTokenByHash(client, { tokenHash });
      if (!token) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }

      if (new Date(token.expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }

      if (token.revoked_at !== null) {
        const revokedTime = new Date(token.revoked_at).getTime();
        const diff = Date.now() - revokedTime;

        const activeFamilyToken = await findActiveFamilyToken(client, { familyId: token.family_id });

        if (activeFamilyToken && diff < 10000) {
          const user = await findUserById(client, { id: token.user_id });
          if (!user || user.status !== 'active') {
            throw new UnauthorizedException({
          code: 'ACCOUNT_DISABLED',
          message: 'Account is disabled',
        });
          }
          const roles = await getUserRoleSlugs(client, { userId: user.id });
          const accessToken = await this.jwtService.signAsync({
            sub: user.id,
            email: user.email,
            roles,
          });

          return {
            accessToken,
            refreshToken: dto.refreshToken,
          };
        }

        await revokeTokenFamily(client, { familyId: token.family_id });
        throw new UnauthorizedException({
          code: 'TOKEN_REUSED',
          message: 'Session terminated due to security violation',
        });
      }

      const user = await findUserById(client, { id: token.user_id });
      if (!user || user.status !== 'active') {
        throw new UnauthorizedException({
          code: 'ACCOUNT_DISABLED',
          message: 'Account is disabled',
        });
      }

      await revokeRefreshToken(client, { tokenId: token.id });

      const rawRefreshToken = randomBytes(32).toString('hex');
      const newTokenHash = createHash('sha256').update(rawRefreshToken).digest('hex');
      const newTokenId = uuidv7();
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

      await createRefreshToken(client, {
        id: newTokenId,
        userId: user.id,
        familyId: token.family_id,
        tokenHash: newTokenHash,
        expiresAt,
      });

      const roles = await getUserRoleSlugs(client, { userId: user.id });
      const accessToken = await this.jwtService.signAsync({
        sub: user.id,
        email: user.email,
        roles,
      });

      return {
        accessToken,
        refreshToken: rawRefreshToken,
      };
    } finally {
      client.release();
    }
  }

  async logout(refreshToken?: string) {
    if (!refreshToken) {
      return;
    }
    const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
    const client = await getPool().connect();
    try {
      const token = await findRefreshTokenByHash(client, { tokenHash });
      if (token && token.revoked_at === null) {
        await revokeRefreshToken(client, { tokenId: token.id });
      }
    } finally {
      client.release();
    }
  }

  async getProfile(userId: string) {
    const client = await getPool().connect();
    try {
      const user = await findUserById(client, { id: userId });
      if (!user) {
        throw new NotFoundException('User not found');
      }
      const roles = await getUserRoleSlugs(client, { userId: user.id });
      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          phone: user.phone,
          avatarUrl: user.avatar_url,
          status: user.status,
          roles,
          lastLoginAt: user.last_login_at,
          createdAt: user.created_at,
          updatedAt: user.updated_at,
        },
      };
    } finally {
      client.release();
    }
  }

  async updateProfile(userId: string, dto: UpdateProfileDTO) {
    const client = await getPool().connect();
    try {
      const user = await updateUserProfile(client, {
        id: userId,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        avatarUrl: dto.avatarUrl,
      });
      if (!user) {
        throw new NotFoundException('User not found');
      }
      const roles = await getUserRoleSlugs(client, { userId: user.id });
      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          phone: user.phone,
          avatarUrl: user.avatar_url,
          status: user.status,
          roles,
          lastLoginAt: user.last_login_at,
          createdAt: user.created_at,
          updatedAt: user.updated_at,
        },
      };
    } finally {
      client.release();
    }
  }

  async changePassword(userId: string, dto: ChangePasswordDTO) {
    const client = await getPool().connect();
    try {
      const user = await findUserById(client, { id: userId });
      if (!user) {
        throw new NotFoundException('User not found');
      }

      const isValid = await argon2.verify(user.password_hash, dto.currentPassword);
      if (!isValid) {
        throw new UnauthorizedException('Current password incorrect');
      }

      const newPasswordHash = await argon2.hash(dto.newPassword);
      await updateUserPassword(client, { id: userId, passwordHash: newPasswordHash });

      await revokeAllUserTokens(client, { userId });
    } finally {
      client.release();
    }
  }

  async forgotPassword(dto: ForgotPasswordDTO) {
    const client = await getPool().connect();
    try {
      const user = await findUserByEmail(client, { email: dto.email });
      if (user && user.status === 'active') {
        const rawToken = randomBytes(32).toString('hex');
        const tokenHash = createHash('sha256').update(rawToken).digest('hex');

        await client.query('BEGIN');
        try {
          await revokeUnusedPasswordResetTokens(client, { userId: user.id });
          await createPasswordResetToken(client, {
            id: uuidv7(),
            userId: user.id,
            tokenHash,
            expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS),
          });
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      client.release();
    }

    // The raw token is the emailed link's secret: auth-svc keeps only its
    // fingerprint. Delivery belongs to the mail path, not to this response.
    // Same body for every address — never echo the address, the token, or
    // whether an account exists.
    return {
      message: 'If an account exists for that email, a password reset link has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDTO): Promise<void> {
    const tokenHash = createHash('sha256').update(dto.token).digest('hex');
    const client = await getPool().connect();

    try {
      await client.query('BEGIN');
      let consumed: PasswordResetTokenRow | null;
      try {
        consumed = await consumePasswordResetToken(client, { tokenHash });
        if (consumed) {
          const user = await findUserById(client, { id: consumed.user_id });
          if (!user || user.status !== 'active') {
            throw new UnauthorizedException({
              code: 'ACCOUNT_DISABLED',
              message: 'Account is disabled',
            });
          }
          // Only a usable link pays for the KDF, so anonymous guesses with
          // random tokens cannot burn CPU.
          const passwordHash = await argon2.hash(dto.newPassword);
          await updateUserPassword(client, { id: user.id, passwordHash });
          await revokeAllUserTokens(client, { userId: user.id });
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }

      if (!consumed) {
        // Expired and already-used links both fail the guarded UPDATE above.
        // The follow-up read only classifies the failure for the client; it
        // says nothing about any account's existence.
        const stale = await findPasswordResetTokenByHash(client, { tokenHash });
        const expired = stale !== null && new Date(stale.expires_at).getTime() <= Date.now();
        throw new UnauthorizedException(
          expired
            ? { code: 'RESET_TOKEN_EXPIRED', message: 'Reset link has expired' }
            : { code: 'RESET_TOKEN_INVALID', message: 'Invalid reset link' },
        );
      }
    } finally {
      client.release();
    }
  }

  async getAddresses(userId: string) {
    const client = await getPool().connect();
    try {
      const addresses = await getUserAddresses(client, { userId });
      return { addresses };
    } finally {
      client.release();
    }
  }

  async createAddress(userId: string, dto: CreateAddressDTO) {
    const client = await getPool().connect();
    let transactionStarted = false;
    try {
      await client.query('BEGIN');
      transactionStarted = true;

      if (dto.isDefault) {
        await unsetDefaultAddress(client, { userId });
      }

      const addressId = uuidv7();
      const address = await createAddressQuery(client, {
        id: addressId,
        userId,
        type: dto.type,
        label: dto.label,
        line1: dto.line1,
        line2: dto.line2,
        city: dto.city,
        state: dto.state,
        postalCode: dto.postalCode,
        country: dto.country,
        isDefault: dto.isDefault,
      });

      await client.query('COMMIT');
      transactionStarted = false;
      return { address };
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore
        }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async updateAddress(userId: string, addressId: string, dto: UpdateAddressDTO) {
    const client = await getPool().connect();
    let transactionStarted = false;
    try {
      await client.query('BEGIN');
      transactionStarted = true;

      const existing = await findAddressByIdAndUser(client, { id: addressId, userId });
      if (!existing) {
        throw new NotFoundException('Address not found');
      }

      if (dto.isDefault) {
        await unsetDefaultAddress(client, { userId });
      }

      const address = await updateAddressQuery(client, {
        id: addressId,
        userId,
        type: dto.type,
        label: dto.label,
        line1: dto.line1,
        line2: dto.line2,
        city: dto.city,
        state: dto.state,
        postalCode: dto.postalCode,
        country: dto.country,
        isDefault: dto.isDefault,
      });

      await client.query('COMMIT');
      transactionStarted = false;
      return { address };
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore
        }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async deleteAddress(userId: string, addressId: string) {
    const client = await getPool().connect();
    try {
      const deleted = await deleteAddressQuery(client, { id: addressId, userId });
      if (!deleted) {
        throw new NotFoundException('Address not found');
      }
    } finally {
      client.release();
    }
  }


  async listUsers(query: ListUsersQueryDTO) {
    const client = await getPool().connect();
    try {
      const result = await listUsersQuery(client, {
        page: query.page,
        perPage: query.perPage,
        status: query.status,
      });

      const sanitizedUsers = result.users.map((u) => ({
        id: u.id,
        email: u.email,
        firstName: u.first_name,
        lastName: u.last_name,
        phone: u.phone,
        avatarUrl: u.avatar_url,
        status: u.status,
        lastLoginAt: u.last_login_at,
        createdAt: u.created_at,
        updatedAt: u.updated_at,
      }));

      return {
        data: sanitizedUsers,
        page: query.page,
        perPage: query.perPage,
        total: result.total,
      };
    } finally {
      client.release();
    }
  }

  async updateUserStatus(userId: string, status: 'active' | 'disabled' | 'pending') {
    const client = await getPool().connect();
    try {
      const user = await updateUserStatusQuery(client, { id: userId, status });
      if (!user) {
        throw new NotFoundException('User not found');
      }

      if (status === 'disabled') {
        await revokeAllUserTokens(client, { userId });
      }

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          phone: user.phone,
          avatarUrl: user.avatar_url,
          status: user.status,
          lastLoginAt: user.last_login_at,
          createdAt: user.created_at,
          updatedAt: user.updated_at,
        },
      };
    } finally {
      client.release();
    }
  }

  async getRoles() {
    const client = await getPool().connect();
    try {
      const roles = await getAllRoles(client);
      return { roles };
    } finally {
      client.release();
    }
  }

  async createRole(dto: CreateRoleDTO) {
    const client = await getPool().connect();
    try {
      const existing = await findRoleBySlug(client, { slug: dto.slug });
      if (existing) {
        throw new ConflictException('Role with this slug already exists');
      }

      const roleId = uuidv7();
      const role = await createRoleQuery(client, {
        id: roleId,
        name: dto.name,
        slug: dto.slug,
        description: dto.description,
      });

      return { role };
    } finally {
      client.release();
    }
  }

  async assignUserRoles(userId: string, roleSlugs: string[]) {
    const client = await getPool().connect();
    try {
      const user = await findUserById(client, { id: userId });
      if (!user) {
        throw new NotFoundException('User not found');
      }

      const roles = await findRolesBySlugs(client, { slugs: roleSlugs });
      if (roles.length !== roleSlugs.length) {
        throw new BadRequestException('One or more specified role slugs do not exist');
      }

      const roleIds = roles.map((r) => r.id);
      await replaceUserRoles(client, { userId, roleIds });

      const updatedRoleSlugs = await getUserRoleSlugs(client, { userId });
      return { userRoles: updatedRoleSlugs };
    } finally {
      client.release();
    }
  }
}
