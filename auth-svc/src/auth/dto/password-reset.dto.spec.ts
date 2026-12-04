import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ForgotPasswordDTO } from './forgot-password.dto.js';
import { ResetPasswordDTO } from './reset-password.dto.js';

describe('password reset DTOs', () => {
  it('normalizes the forgot email and rejects malformed addresses', async () => {
    const dto = plainToInstance(ForgotPasswordDTO, {
      email: '  Ana@Example.COM  ',
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto.email).toBe('ana@example.com');

    const bad = plainToInstance(ForgotPasswordDTO, { email: 'not-an-email' });
    expect((await validate(bad)).length).toBeGreaterThan(0);

    const missing = plainToInstance(ForgotPasswordDTO, {});
    expect((await validate(missing)).length).toBeGreaterThan(0);
  });

  it('requires a token and applies the shared password rule on reset', async () => {
    const dto = plainToInstance(ResetPasswordDTO, {
      token: 'tok_123',
      newPassword: 'Password123',
    });
    expect(await validate(dto)).toEqual([]);

    const noToken = plainToInstance(ResetPasswordDTO, {
      newPassword: 'Password123',
    });
    expect((await validate(noToken)).length).toBeGreaterThan(0);

    for (const newPassword of ['short1', 'abcdefgh', '12345678', 'x'.repeat(129)]) {
      const bad = plainToInstance(ResetPasswordDTO, { token: 'tok_123', newPassword });
      expect((await validate(bad)).length).toBeGreaterThan(0);
    }
  });
});
