import { clearAuthCookie, privateJson } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function POST() {
  const response = privateJson({ success: true, message: 'Logged out' });
  clearAuthCookie(response);
  return response;
}
