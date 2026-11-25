import { HttpStatus } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { ForgotPasswordDTO } from './dto/forgot-password.dto.js';
import { ResetPasswordDTO } from './dto/reset-password.dto.js';

describe('AuthController password reset routes', () => {
  const authService = {
    forgotPassword: vi.fn(),
    resetPassword: vi.fn(),
  };

  async function makeController() {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        // The controller also mounts JWT-guarded routes; the testing module
        // instantiates those guards even though these two tests never call them.
        { provide: JwtService, useValue: { verifyAsync: vi.fn() } },
      ],
    }).compile();
    return module.get<AuthController>(AuthController);
  }

  it('accepts a forgot request with 202 and forwards the DTO untouched', async () => {
    const controller = await makeController();
    const dto = { email: 'ana@example.com' } as ForgotPasswordDTO;
    authService.forgotPassword.mockResolvedValueOnce({ message: 'accepted' });

    await expect(controller.forgotPassword(dto)).resolves.toEqual({ message: 'accepted' });
    expect(authService.forgotPassword).toHaveBeenCalledWith(dto);
    const handler = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'forgotPassword',
    )?.value;
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.ACCEPTED);
  });

  it('answers a successful reset with 204 and forwards token plus new password', async () => {
    const controller = await makeController();
    const dto = { token: 'tok_123', newPassword: 'NewPassword123' } as ResetPasswordDTO;

    await expect(controller.resetPassword(dto)).resolves.toBeUndefined();
    expect(authService.resetPassword).toHaveBeenCalledWith(dto);
    const handler = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'resetPassword',
    )?.value;
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.NO_CONTENT);
  });
});
