import { randomBytes } from 'crypto';
import { signJWT } from '@/lib/auth';
import { hashPassword, privateJson, setAuthCookie } from '@/lib/server-auth';
import { dataStore } from '@/lib/data-store';
import { z } from 'zod';
import type { User } from '@/types';

export const dynamic = 'force-dynamic';

const signupApiSchema = z.object({
  displayName: z.string().trim().min(2, 'ชื่อ-นามสกุลต้องมีอย่างน้อย 2 ตัวอักษร').max(50),
  username: z.string().trim().min(3).max(40).optional(),
  email: z.string().trim().email('อีเมลไม่ถูกต้อง').max(120).optional(),
  phoneNumber: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (!val) return true;
        const digits = val.replace(/\D/g, '');
        return digits.length >= 9 && digits.length <= 15;
      },
      { message: 'กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง' }
    )
    .optional()
    .or(z.literal('')),
  password: z.string().min(6, 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร').max(128),
});

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return privateJson({ success: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' }, 400);
    }

    const parsed = signupApiSchema.safeParse(body);
    if (!parsed.success) {
      return privateJson(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'กรุณากรอกข้อมูลให้ครบถ้วน',
        },
        400
      );
    }

    const { displayName, email, username, password, phoneNumber } = parsed.data;
    const rawIdentifier = email || username;
    if (!rawIdentifier) {
      return privateJson({ success: false, error: 'กรุณาระบุไอดีหรืออีเมล' }, 400);
    }

    const calculatedEmail = rawIdentifier.includes('@')
      ? rawIdentifier.toLowerCase().trim()
      : `${rawIdentifier.toLowerCase().trim().replace(/[^a-z0-9._-]/g, '')}@pawsandco.com`;

    if (!calculatedEmail || calculatedEmail.startsWith('@')) {
      return privateJson({ success: false, error: 'รูปแบบไอดีหรืออีเมลไม่ถูกต้อง' }, 400);
    }

    const now = new Date().toISOString();
    const newUser: User = {
      id: `usr_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
      email: calculatedEmail,
      displayName,
      role: 'USER',
      phoneNumber: phoneNumber || '',
      preferredLanguage: 'th',
      emailNotifications: true,
      smsNotifications: false,
      avatarUrl: '/images/default-avatar.svg',
      createdAt: now,
      updatedAt: now,
    };

    const passwordHash = hashPassword(password);
    const createdUser = await dataStore.addUser(newUser, passwordHash);

    const token = await signJWT({
      userId: createdUser.id,
      email: createdUser.email,
      role: createdUser.role,
      displayName: createdUser.displayName,
    });

    const response = privateJson({
      success: true,
      data: { user: createdUser },
    }, 201);

    setAuthCookie(response, token, false);
    return response;
  } catch (error) {
    if (error instanceof Error && error.message === 'EMAIL_ALREADY_EXISTS') {
      return privateJson(
        { success: false, error: 'ไอดีหรืออีเมลนี้ถูกใช้งานแล้ว กรุณาเข้าสู่ระบบหรือใช้ไอดีอื่น' },
        409
      );
    }
    console.error('[POST /api/auth/signup]', error);
    return privateJson({ success: false, error: 'ไม่สามารถสมัครสมาชิกได้ในขณะนี้' }, 500);
  }
}
