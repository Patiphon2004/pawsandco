import { dataStore } from '@/lib/data-store';
import { privateJson, requireAdmin } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const [users, pets, devices, alerts, storage] = await Promise.all([
      dataStore.getUsers(),
      dataStore.getPets(),
      dataStore.getDevices(),
      dataStore.getAlerts(),
      dataStore.getStorageHealth(),
    ]);

    return privateJson({
      success: true,
      data: {
        users,
        pets,
        devices,
        alerts,
        storage,
        uptimeSeconds: Math.round(process.uptime()),
        mode: dataStore.isPostgres() ? 'cloud_postgres' : 'local_jsonl',
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error('[GET /api/admin/overview]', error);
    return privateJson({ success: false, error: 'ไม่สามารถโหลดข้อมูลระบบแอดมินได้' }, 500);
  }
}
