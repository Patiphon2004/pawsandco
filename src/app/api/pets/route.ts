import { dataStore } from '@/lib/data-store';
import { privateJson, requireAuth } from '@/lib/server-auth';
import { createPetApiSchema } from '@/schemas/pet.schema';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const pets = await dataStore.getPets(auth.session.userId);
    return privateJson({
      success: true,
      data: pets,
    });
  } catch (error) {
    console.error('[GET /api/pets]', error);
    return privateJson({ success: false, error: 'ไม่สามารถโหลดข้อมูลสัตว์เลี้ยงได้' }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return privateJson({ success: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' }, 400);
    }

    const parsed = createPetApiSchema.safeParse(body);
    if (!parsed.success) {
      return privateJson(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'กรุณากรอกข้อมูลสัตว์เลี้ยงให้ครบถ้วน',
        },
        422
      );
    }

    const data = parsed.data;
    const photoUrls =
      data.photoUrls && data.photoUrls.length > 0
        ? data.photoUrls
        : data.primaryPhotoUrl
          ? [data.primaryPhotoUrl]
          : ['/images/default-avatar.svg'];
    const primaryPhotoUrl = data.primaryPhotoUrl || photoUrls[0];

    const newPet = await dataStore.createPet({
      userId: auth.session.userId,
      name: data.name,
      species: data.species,
      breed: data.breed,
      age: data.age,
      gender: data.gender,
      weight: data.weight,
      coatColor: data.coatColor,
      healthNotes: data.healthNotes,
      primaryPhotoUrl,
      photoUrls,
      deviceId: data.deviceId || undefined,
      initialSafeZone: data.initialSafeZone,
      batterySaver: data.batterySaver,
      proAlerts: data.proAlerts,
      isLost: false,
    });

    return privateJson({ success: true, data: newPet }, 201);
  } catch (error) {
    if (error instanceof Error && error.message === 'DEVICE_OWNED_BY_OTHER_USER') {
      return privateJson(
        { success: false, error: 'ปลอกคอนี้ถูกผูกกับบัญชีอื่นอยู่แล้ว ไม่สามารถจับคู่ซ้ำได้' },
        409
      );
    }
    console.error('[POST /api/pets]', error);
    return privateJson({ success: false, error: 'ไม่สามารถเพิ่มข้อมูลสัตว์เลี้ยงได้' }, 500);
  }
}
