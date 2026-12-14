import { signJWT } from '@/lib/auth';
import {
  privateJson,
  setAuthCookie,
  verifyDemoAccountCredentials,
  verifyPassword,
} from '@/lib/server-auth';
import { dataStore } from '@/lib/data-store';
import { loginSchema } from '@/schemas/auth.schema';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return privateJson({ success: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' }, 400);
    }

    const rawIdentifier =
      typeof body?.identifier === 'string'
        ? body.identifier
        : typeof body?.email === 'string'
          ? body.email
          : typeof body?.username === 'string'
            ? body.username
            : '';

    const parsed = loginSchema.safeParse({
      identifier: rawIdentifier.trim(),
      password: typeof body?.password === 'string' ? body.password : '',
      rememberMe: Boolean(body?.rememberMe),
    });

    if (!parsed.success) {
      return privateJson(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'กรุณากรอกไอดีและรหัสผ่านให้ถูกต้อง',
        },
        400
      );
    }

    const { identifier, password, rememberMe } = parsed.data;
    const normalized = identifier.trim().toLowerCase();
    const lookupEmail = normalized.includes('@') ? normalized : `${normalized}@pawsandco.com`;

    // 1. Check real stored credentials in dataStore
    let user = null;
    const authRecord = await dataStore.getUserWithAuthByEmail(lookupEmail);
    if (authRecord?.passwordHash && verifyPassword(password, authRecord.passwordHash)) {
      user = authRecord.user;
    }

    // 2. Fall back to configured demo accounts when NEXT_PUBLIC_DEMO_MODE=true
    if (!user) {
      user = await verifyDemoAccountCredentials(identifier, password);
    }

    if (!user) {
      return privateJson({ success: false, error: 'ไอดีหรือรหัสผ่านไม่ถูกต้อง' }, 401);
    }

    const token = await signJWT(
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        displayName: user.displayName,
      },
      rememberMe ? '30d' : '7d'
    );

    const response = privateJson({
      success: true,
      data: { user },
    });

    setAuthCookie(response, token, rememberMe);
    return response;
  } catch (error) {
    console.error('[POST /api/auth/login]', error);
    return privateJson({ success: false, error: 'ไม่สามารถเข้าสู่ระบบได้ในขณะนี้' }, 500);
  }
}
