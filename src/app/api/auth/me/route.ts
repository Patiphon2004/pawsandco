import { getAuthSession, privateJson } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await getAuthSession();
    if (!session) {
      return privateJson({ success: false, error: 'Unauthorized' }, 401);
    }

    return privateJson({
      success: true,
      data: { user: session.user },
    });
  } catch (error) {
    console.error('[GET /api/auth/me]', error);
    return privateJson({ success: false, error: 'ไม่สามารถตรวจสอบสิทธิ์ได้ในขณะนี้' }, 500);
  }
}
