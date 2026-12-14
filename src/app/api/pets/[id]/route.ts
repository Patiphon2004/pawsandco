import { dataStore } from '@/lib/data-store';
import { privateJson, requireAuth } from '@/lib/server-auth';
import { updatePetApiSchema } from '@/schemas/pet.schema';
import type { Pet, PetPhoto, SafeZone, Vaccination } from '@/types';

export const dynamic = 'force-dynamic';

function canAccessPet(pet: Pet, userId: string, role: 'USER' | 'ADMIN'): boolean {
  return pet.userId === userId || role === 'ADMIN';
}

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const pet = await dataStore.getPetById(params.id);
    if (!pet || !canAccessPet(pet, auth.session.userId, auth.session.role)) {
      return privateJson({ success: false, error: 'Pet not found' }, 404);
    }

    return privateJson({
      success: true,
      data: pet,
    });
  } catch (error) {
    console.error('[GET /api/pets/[id]]', error);
    return privateJson({ success: false, error: 'ไม่สามารถโหลดข้อมูลสัตว์เลี้ยงได้' }, 500);
  }
}

export async function PUT(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return privateJson({ success: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' }, 400);
    }

    const pet = await dataStore.getPetById(params.id);
    if (!pet || !canAccessPet(pet, auth.session.userId, auth.session.role)) {
      return privateJson({ success: false, error: 'Pet not found' }, 404);
    }

    const parsed = updatePetApiSchema.safeParse(body);
    if (!parsed.success) {
      return privateJson(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลสัตว์เลี้ยงไม่ถูกต้อง',
        },
        422
      );
    }

    const data = parsed.data;
    const now = new Date().toISOString();

    const safeUpdates: Partial<Pet> = {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.species !== undefined ? { species: data.species } : {}),
      ...(data.breed !== undefined ? { breed: data.breed } : {}),
      ...(data.age !== undefined ? { age: data.age } : {}),
      ...(data.gender !== undefined ? { gender: data.gender } : {}),
      ...(data.weight !== undefined ? { weight: data.weight } : {}),
      ...(data.coatColor !== undefined ? { coatColor: data.coatColor ?? undefined } : {}),
      ...(data.healthNotes !== undefined ? { healthNotes: data.healthNotes ?? undefined } : {}),
      ...(data.primaryPhotoUrl !== undefined ? { primaryPhotoUrl: data.primaryPhotoUrl } : {}),
      ...(data.batterySaver !== undefined ? { batterySaver: data.batterySaver } : {}),
      ...(data.proAlerts !== undefined ? { proAlerts: data.proAlerts } : {}),
      ...(data.isLost !== undefined ? { isLost: data.isLost } : {}),
      ...(data.deviceId !== undefined ? { deviceId: data.deviceId ?? '' } : {}),
      ...(data.photos !== undefined
        ? {
            photos: data.photos.map(
              (p): PetPhoto => ({
                id: p.id || '',
                petId: pet.id,
                url: p.url,
                isPrimary: Boolean(p.isPrimary),
                caption: p.caption ?? undefined,
                createdAt: p.createdAt || now,
              })
            ),
          }
        : {}),
      ...(data.safeZones !== undefined
        ? {
            safeZones: data.safeZones.map(
              (z): SafeZone => ({
                id: z.id || '',
                petId: pet.id,
                name: z.name,
                latitude: z.latitude,
                longitude: z.longitude,
                radius: z.radius,
                isActive: z.isActive,
                createdAt: z.createdAt || now,
                updatedAt: now,
              })
            ),
          }
        : {}),
      ...(data.vaccinations !== undefined
        ? {
            vaccinations: data.vaccinations.map(
              (v): Vaccination => ({
                id: v.id || '',
                petId: pet.id,
                vaccineName: v.vaccineName,
                administeredDate: v.administeredDate,
                nextDueDate: v.nextDueDate ?? undefined,
                veterinarian: v.veterinarian ?? undefined,
                clinicName: v.clinicName ?? undefined,
                batchNumber: v.batchNumber ?? undefined,
                notes: v.notes ?? undefined,
              })
            ),
          }
        : {}),
      ...(data.publicProfile !== undefined
        ? {
            publicProfile: {
              id: data.publicProfile.id || pet.publicProfile?.id || '',
              petId: pet.id,
              qrCodeId: pet.qrCodeId,
              displayName: data.publicProfile.displayName,
              species: data.publicProfile.species,
              breed: data.publicProfile.breed,
              photoUrl: data.publicProfile.photoUrl,
              secondaryPhotos: data.publicProfile.secondaryPhotos ?? [],
              contactPhone: data.publicProfile.contactPhone,
              contactEmail: data.publicProfile.contactEmail ?? undefined,
              allowDirectCall: data.publicProfile.allowDirectCall,
              allowFoundReport: data.publicProfile.allowFoundReport,
              specialNeeds: data.publicProfile.specialNeeds ?? undefined,
              rewardNote: data.publicProfile.rewardNote ?? undefined,
              customMessage: data.publicProfile.customMessage ?? undefined,
              isLost: data.publicProfile.isLost,
            },
          }
        : {}),
    };

    const updated = await dataStore.updatePet(params.id, safeUpdates);
    if (!updated) {
      return privateJson({ success: false, error: 'Pet not found' }, 404);
    }

    return privateJson({
      success: true,
      data: updated,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'DEVICE_OWNED_BY_OTHER_USER') {
      return privateJson(
        { success: false, error: 'ปลอกคอนี้ถูกผูกกับบัญชีอื่นอยู่แล้ว ไม่สามารถจับคู่ซ้ำได้' },
        409
      );
    }
    console.error('[PUT /api/pets/[id]]', error);
    return privateJson({ success: false, error: 'ไม่สามารถอัปเดตข้อมูลสัตว์เลี้ยงได้' }, 500);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const pet = await dataStore.getPetById(params.id);
    if (!pet || !canAccessPet(pet, auth.session.userId, auth.session.role)) {
      return privateJson({ success: false, error: 'Pet not found' }, 404);
    }

    const deleted = await dataStore.deletePet(params.id);
    if (!deleted) {
      return privateJson({ success: false, error: 'Pet not found' }, 404);
    }

    return privateJson({
      success: true,
      message: 'Pet deleted successfully',
    });
  } catch (error) {
    console.error('[DELETE /api/pets/[id]]', error);
    return privateJson({ success: false, error: 'ไม่สามารถลบข้อมูลสัตว์เลี้ยงได้' }, 500);
  }
}
