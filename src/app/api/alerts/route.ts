import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { dataStore } from '@/lib/data-store';
import { verifyJWT } from '@/lib/auth';
import { calculateDistanceMeters, formatDistance, formatTimeAgo } from '@/lib/utils';
import type { Alert } from '@/types';

export const dynamic = 'force-dynamic';

async function getUserId() {
  const token = cookies().get('paws_auth_token')?.value;
  if (!token) return 'usr_demo_01';
  const payload = await verifyJWT(token);
  return payload?.userId || 'usr_demo_01';
}

export async function GET() {
  const userId = await getUserId();
  const storedAlerts = await dataStore.getAlerts(userId);
  const pets = await dataStore.getPets(userId);

  // Derive live factual alerts for current real device/geofence state
  const liveAlerts: Alert[] = [];
  for (const pet of pets) {
    const dev = pet.device;
    if (dev && !dev.isOnline) {
      liveAlerts.push({
        id: `live_offline_${pet.id}`,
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
        isRead: false,
        timestamp: dev.lastSeenAt || pet.updatedAt,
      });
    }

    if (pet.latestLocation && pet.safeZones.some((z) => z.isActive)) {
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

      if (nearest && nearest.distance > nearest.zone.radius) {
        liveAlerts.push({
          id: `live_out_zone_${pet.id}_${nearest.zone.id}`,
          userId,
          petId: pet.id,
          petName: pet.name,
          petAvatarUrl: pet.primaryPhotoUrl,
          type: 'ZONE_EXIT',
          title: `${pet.name} อยู่นอกเขต "${nearest.zone.name}"`,
          message: `ตำแหน่งล่าสุดห่างจากจุดศูนย์กลาง ${formatDistance(nearest.distance)} (เกินรัศมี ${nearest.zone.radius.toLocaleString()} ม.)`,
          severity: 'CRITICAL',
          isRead: false,
          timestamp: pet.latestLocation.timestamp,
          location: {
            latitude: pet.latestLocation.latitude,
            longitude: pet.latestLocation.longitude,
          },
        });
      }
    }

    const battery = dev?.batteryLevel ?? pet.latestLocation?.batteryLevel;
    if (typeof battery === 'number' && battery <= 20) {
      liveAlerts.push({
        id: `live_low_bat_${pet.id}`,
        userId,
        petId: pet.id,
        petName: pet.name,
        petAvatarUrl: pet.primaryPhotoUrl,
        type: 'LOW_BATTERY',
        title: `แบตเตอรี่ปลอกคอ ${pet.name} เหลือน้อย (${battery}%)`,
        message: 'กรุณานำปลอกคอไปชาร์จไฟผ่านพอร์ต USB Type-C',
        severity: 'WARNING',
        isRead: false,
        timestamp: dev?.lastSeenAt || pet.updatedAt,
      });
    }
  }

  return NextResponse.json({
    success: true,
    data: [...liveAlerts, ...storedAlerts],
  });
}

export async function PATCH() {
  const userId = await getUserId();
  const updated = await dataStore.markAllAlertsAsRead(userId);
  return NextResponse.json({
    success: true,
    data: { markedRead: updated },
  });
}
