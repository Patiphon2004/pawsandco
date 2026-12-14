import { dataStore } from '@/lib/data-store';
import { privateJson, requireAuth } from '@/lib/server-auth';
import { evaluateGeofenceSync } from '@/lib/iot-api';
import { calculateDistanceMeters, formatDistance, formatTimeAgo } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const userId = auth.session.userId;
    const pets = await dataStore.getPets(userId);

    // Persist factual status alerts with a 30-min dedupe window so "Mark all read" persists cleanly
    for (const pet of pets) {
      if (!pet.proAlerts) continue;
      const dev = pet.device;

      if (dev && !dev.isOnline) {
        await dataStore.addAlert(
          {
            userId,
            petId: pet.id,
            petName: pet.name,
            petAvatarUrl: pet.primaryPhotoUrl,
            type: 'DEVICE_OFFLINE',
            title: `ปลอกคอของ ${pet.name} ออฟไลน์`,
            message: dev.lastSeenAt
              ? `ไม่ได้รับสัญญาณจากบอร์ดมาแล้ว (${formatTimeAgo(dev.lastSeenAt, 'th')}) — กรุณาตรวจสอบ Wi-Fi/ซิม หรือแบตเตอรี่`
              : 'ยังไม่เคยได้รับสัญญาณจากบอร์ด',
            severity: 'WARNING',
            timestamp: dev.lastSeenAt || pet.updatedAt,
          },
          30 * 60 * 1000
        );
      }

      if (pet.latestLocation && pet.safeZones.some((z) => z.isActive)) {
        const geofence = evaluateGeofenceSync(
          pet.safeZones,
          pet.latestLocation.latitude,
          pet.latestLocation.longitude
        );

        // Only alert when outside ALL active safe zones (fixes multi-zone false ZONE_EXIT)
        if (!geofence.insideSafeZone) {
          const activeZones = pet.safeZones.filter((z) => z.isActive);
          const nearest = activeZones
            .map((zone) => ({
              zone,
              distance: calculateDistanceMeters(
                pet.latestLocation!.latitude,
                pet.latestLocation!.longitude,
                zone.latitude,
                zone.longitude
              ),
            }))
            .sort((a, b) => a.distance - b.distance)[0];

          if (nearest) {
            await dataStore.addAlert(
              {
                userId,
                petId: pet.id,
                petName: pet.name,
                petAvatarUrl: pet.primaryPhotoUrl,
                type: 'ZONE_EXIT',
                title: `${pet.name} อยู่นอกเขต "${nearest.zone.name}"`,
                message: `ตำแหน่งล่าสุดห่างจากจุดศูนย์กลาง ${formatDistance(nearest.distance)} (เกินรัศมี ${nearest.zone.radius.toLocaleString()} ม.)`,
                severity: 'CRITICAL',
                timestamp: pet.latestLocation.timestamp,
                location: {
                  latitude: pet.latestLocation.latitude,
                  longitude: pet.latestLocation.longitude,
                },
              },
              30 * 60 * 1000
            );
          }
        }
      }

      const battery = dev?.batteryLevel ?? pet.latestLocation?.batteryLevel;
      if (typeof battery === 'number' && battery <= 20) {
        await dataStore.addAlert(
          {
            userId,
            petId: pet.id,
            petName: pet.name,
            petAvatarUrl: pet.primaryPhotoUrl,
            type: 'LOW_BATTERY',
            title: `แบตเตอรี่ปลอกคอ ${pet.name} เหลือน้อย (${battery}%)`,
            message: 'กรุณานำปลอกคอไปชาร์จไฟผ่านพอร์ต USB Type-C',
            severity: 'WARNING',
            timestamp: dev?.lastSeenAt || pet.updatedAt,
          },
          30 * 60 * 1000
        );
      }
    }

    const storedAlerts = await dataStore.getAlerts(userId);
    return privateJson({
      success: true,
      data: storedAlerts,
    });
  } catch (error) {
    console.error('[GET /api/alerts]', error);
    return privateJson({ success: false, error: 'ไม่สามารถโหลดการแจ้งเตือนได้' }, 500);
  }
}

export async function PATCH() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const updated = await dataStore.markAllAlertsAsRead(auth.session.userId);
    return privateJson({
      success: true,
      data: { markedRead: updated },
    });
  } catch (error) {
    console.error('[PATCH /api/alerts]', error);
    return privateJson({ success: false, error: 'ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้' }, 500);
  }
}
