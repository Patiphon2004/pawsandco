import { dataStore } from '@/lib/data-store';
import { privateJson, requireAuth } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

/**
 * Returns live devices from storage: all devices for ADMIN, or user's paired + unbound devices for USER.
 */
export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const [allDevices, allPets] = await Promise.all([
      dataStore.getDevices(),
      dataStore.getPets(),
    ]);

    if (auth.session.role === 'ADMIN') {
      return privateJson({ success: true, data: allDevices });
    }

    const ownerByDeviceId = new Map<string, string>();
    for (const pet of allPets) {
      if (pet.deviceId) ownerByDeviceId.set(pet.deviceId, pet.userId);
    }

    const visibleDevices = allDevices.filter((dev) => {
      const ownerId = ownerByDeviceId.get(dev.id);
      return !ownerId || ownerId === auth.session.userId;
    });

    return privateJson({ success: true, data: visibleDevices });
  } catch (error) {
    console.error('[GET /api/devices]', error);
    return privateJson({ success: false, error: 'ไม่สามารถโหลดรายการปลอกคอได้' }, 500);
  }
}
