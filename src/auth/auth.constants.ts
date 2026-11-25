/** Shared access-token protocol values; auth-svc signs with the same constants. */
export const JWT_ISSUER = 'ecom-auth';
export const JWT_AUDIENCE = 'ecom-api';
export const JWT_ALGORITHM = 'HS256' as const;
export const JWT_CLOCK_TOLERANCE_SECONDS = 30;
