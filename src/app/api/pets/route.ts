import { NextResponse } from 'next/server';
import { dataStore } from '@/lib/data-store';
import { cookies } from 'next/headers';
import { verifyJWT } from '@/lib/auth';

export const dynamic = 'force-dynamic';

async function getUserId() {
  const token = cookies().get('paws_auth_token')?.value;
  if (!token) return 'usr_demo_01';
  const payload = await verifyJWT(token);
  return payload?.userId || 'usr_demo_01';
}

export async function GET() {
  try {
    const pets = await dataStore.getPets(await getUserId());
    return NextResponse.json({
      success: true,
      data: pets,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      name,
      species,
      breed,
      age,
      gender,
      weight,
      healthNotes,
      primaryPhotoUrl,
      photoUrls,
      deviceId,
      initialSafeZone,
    } = body;

    if (!name || !breed) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกชื่อและสายพันธุ์ของสัตว์เลี้ยง' },
        { status: 400 }
      );
    }

    const newPet = await dataStore.createPet({
      userId: await getUserId(),
      name,
      species: species || 'DOG',
      breed,
      age: Number(age) || 1,
      gender: gender || 'MALE',
      weight: Number(weight) || 10,
      healthNotes,
      primaryPhotoUrl: primaryPhotoUrl || photoUrls[0],
      photoUrls: photoUrls || [primaryPhotoUrl],
      deviceId,
      initialSafeZone,
      batterySaver: false,
      proAlerts: true,
      isLost: false,
    });

    return NextResponse.json({
      success: true,
      data: newPet,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Server error' },
      { status: 500 }
    );
  }
}
