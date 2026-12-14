import { SignJWT, jwtVerify } from 'jose';

export const AUTH_COOKIE_NAME = 'paws_auth_token';

const DEV_FALLBACK_JWT_SECRET = 'pawsandco-local-dev-only-jwt-secret-key-2026';

function getJwtSecretKey(): Uint8Array {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return new TextEncoder().encode(configured);
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be set (min 16 characters) in production.');
  }

  return new TextEncoder().encode(DEV_FALLBACK_JWT_SECRET);
}

export interface JWTPayload {
  userId: string;
  email: string;
  role: 'USER' | 'ADMIN';
  displayName: string;
  [key: string]: unknown;
}

/**
 * Sign a new JWT token using jose (Edge & Node compatible).
 */
export async function signJWT(payload: JWTPayload, expiresIn = '7d'): Promise<string> {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getJwtSecretKey());
}

/**
 * Verify a JWT token (Edge & Node compatible).
 */
export async function verifyJWT(token: string): Promise<JWTPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ['HS256'],
    });
    if (
      typeof payload.userId !== 'string' ||
      typeof payload.email !== 'string' ||
      (payload.role !== 'USER' && payload.role !== 'ADMIN')
    ) {
      return null;
    }
    return payload as unknown as JWTPayload;
  } catch {
    return null;
  }
}
