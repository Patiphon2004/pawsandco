import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyJWT } from '@/lib/auth';
import { dataStore } from '@/lib/data-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get('paws_auth_token')?.value;

    if (!token) {
      // Default to demo user for smooth prototype demonstration
      const users = await dataStore.getUsers();
      return NextResponse.json({
        success: true,
        data: { user: users[0] },
      });
    }

    const payload = await verifyJWT(token);
    if (!payload) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const users = await dataStore.getUsers();
    const user = (await dataStore.getUserById(payload.userId)) || users[0];
    return NextResponse.json({
      success: true,
      data: { user },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Server error' },
      { status: 500 }
    );
  }
}
