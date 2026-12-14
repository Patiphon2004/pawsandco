import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE_NAME, verifyJWT } from '@/lib/auth';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/pets',
  '/pet/',
  '/history',
  '/hardware',
  '/settings',
  '/admin',
];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (!isProtectedPath(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const payload = token ? await verifyJWT(token) : null;

  if (!payload) {
    const authUrl = new URL('/auth', request.url);
    const nextPath = `${pathname}${search}`;
    if (nextPath && nextPath !== '/dashboard') {
      authUrl.searchParams.set('next', nextPath);
    }
    return NextResponse.redirect(authUrl);
  }

  if ((pathname === '/admin' || pathname.startsWith('/admin/')) && payload.role !== 'ADMIN') {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/pets/:path*',
    '/pet/:path*',
    '/history/:path*',
    '/hardware/:path*',
    '/settings/:path*',
    '/admin/:path*',
  ],
};
