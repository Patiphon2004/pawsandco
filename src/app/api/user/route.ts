import { dataStore } from '@/lib/data-store';
import { privateJson, requireAuth } from '@/lib/server-auth';
import { updateUserApiSchema } from '@/schemas/user.schema';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    return privateJson({
      success: true,
      data: auth.session.user,
    });
  } catch (error) {
    console.error('[GET /api/user]', error);
    return privateJson({ success: false, error: 'ไม่สามารถโหลดข้อมูลผู้ใช้ได้' }, 500);
  }
}

export async function PUT(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return privateJson({ success: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' }, 400);
    }

    const parsed = updateUserApiSchema.safeParse(body);
    if (!parsed.success) {
      return privateJson(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลโปรไฟล์ไม่ถูกต้อง',
        },
        422
      );
    }

    const updated = await dataStore.updateUser(auth.session.userId, parsed.data);
    if (!updated) {
      return privateJson({ success: false, error: 'User not found' }, 404);
    }

    return privateJson({
      success: true,
      data: updated,
    });
  } catch (error) {
    console.error('[PUT /api/user]', error);
    return privateJson({ success: false, error: 'ไม่สามารถบันทึกโปรไฟล์ได้' }, 500);
  }
}
