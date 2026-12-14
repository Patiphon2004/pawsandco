import 'server-only';

import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { AUTH_COOKIE_NAME, JWTPayload, verifyJWT } from '@/lib/auth';
import { dataStore } from '@/lib/data-store';
import type { User } from '@/types';

const SCRYPT_KEYLEN = 64;
const SCRYPT_PREFIX = 'scrypt$';

export interface AuthSession {
  userId: string;
  email: string;
  role: 'USER' | 'ADMIN';
  displayName: string;
  user: User;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith(SCRYPT_PREFIX)) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = scryptSync(password, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function setAuthCookie(response: NextResponse, token: string, rememberMe = false): void {
  const maxAge = rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24 * 7;
  response.cookies.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

export function clearAuthCookie(response: NextResponse): void {
  response.cookies.set(AUTH_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function privateJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
    },
  });
}

export async function getAuthSession(): Promise<AuthSession | null> {
  const token = cookies().get(AUTH_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload: JWTPayload | null = await verifyJWT(token);
  if (!payload) return null;

  const user = await dataStore.getUserById(payload.userId);
  if (!user) return null;

  return {
    userId: user.id,
    email: user.email,
    role: user.role,
    displayName: user.displayName,
    user,
  };
}

export async function requireAuth(): Promise<
  | { ok: true; session: AuthSession }
  | { ok: false; response: NextResponse }
> {
  const session = await getAuthSession();
  if (!session) {
    return {
      ok: false,
      response: privateJson({ success: false, error: 'Unauthorized' }, 401),
    };
  }
  return { ok: true, session };
}

export async function requireAdmin(): Promise<
  | { ok: true; session: AuthSession }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuth();
  if (!auth.ok) return auth;
  if (auth.session.role !== 'ADMIN') {
    return {
      ok: false,
      response: privateJson({ success: false, error: 'Forbidden: Admin access required' }, 403),
    };
  }
  return auth;
}

/**
 * Resolve demo credentials only when NEXT_PUBLIC_DEMO_MODE is enabled.
 * Always resolves against real persisted users in dataStore so cookies and DB stay aligned.
 */
export async function verifyDemoAccountCredentials(
  identifierOrEmail: string,
  password: string
): Promise<User | null> {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== 'true') return null;

  const normalized = identifierOrEmail.trim().toLowerCase();

  if (
    (normalized === 'somchai' ||
      normalized === 'somchai@pawsandco.com' ||
      normalized === 'demo@pawsandco.com' ||
      normalized === 'demo' ||
      normalized === 'user') &&
    (password === 'paws1234' || password === 'demo1234')
  ) {
    return (
      (await dataStore.getUserById('usr_demo_01')) ||
      (await dataStore.getUserByEmail('demo@pawsandco.com')) ||
      null
    );
  }

  if (
    (normalized === 'admin' || normalized === 'admin@pawsandco.com') &&
    (password === 'admin1234' || password === 'paws1234')
  ) {
    return (
      (await dataStore.getUserById('usr_admin_01')) ||
      (await dataStore.getUserByEmail('admin@pawsandco.com')) ||
      null
    );
  }

  return null;
}
