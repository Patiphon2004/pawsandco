import { dataStore } from '@/lib/data-store';
import { privateJson, requireAuth } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const pet = await dataStore.getPetById(params.id);
    if (!pet || (pet.userId !== auth.session.userId && auth.session.role !== 'ADMIN')) {
      return privateJson({ success: false, error: 'Pet not found' }, 404);
    }

    const { searchParams } = new URL(request.url);
    const from = searchParams.get('from') || undefined;
    const to = searchParams.get('to') || undefined;
    const limitParam = searchParams.get('limit');
    const limit = limitParam ? Number(limitParam) : undefined;

    const locations = await dataStore.getLocationsByPetId(params.id, {
      from,
      to,
      limit: Number.isFinite(limit) ? limit : undefined,
    });

    return privateJson({
      success: true,
      data: locations,
    });
  } catch (error) {
    console.error('[GET /api/pets/[id]/history]', error);
    return privateJson({ success: false, error: 'ไม่สามารถโหลดประวัติเส้นทางได้' }, 500);
  }
}
