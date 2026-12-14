import { z } from 'zod';
import { dataStore } from '@/lib/data-store';
import { privateJson, requireAuth } from '@/lib/server-auth';
import { evaluateGeofenceSync, formatZodIssues } from '@/lib/iot-api';
import { LocationEventType } from '@/types';

export const dynamic = 'force-dynamic';

const bleSightingSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().min(0).max(10000).optional(),
  beaconName: z.string().trim().min(1).max(64).optional(),
  bleMac: z.string().trim().min(6).max(32).optional(),
  deviceId: z.string().trim().min(3).max(64).optional(),
  boxCode: z.string().trim().min(3).max(64).optional(),
  batteryLevel: z.number().finite().min(0).max(100).optional(),
  rssi: z.number().finite().min(-120).max(20).optional(),
  estimatedDistanceMeters: z.number().finite().min(0).max(500).optional(),
  firmwareVersion: z.string().trim().min(1).max(40).optional(),
  updateSafeZoneCenter: z.boolean().optional(),
});

export async function POST(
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
      return privateJson(
        { success: false, error: 'INVALID_JSON', message: 'ข้อมูล JSON ไม่ถูกต้อง' },
        400
      );
    }

    const parsed = bleSightingSchema.safeParse(body);
    if (!parsed.success) {
      return privateJson(
        {
          success: false,
          error: 'VALIDATION_ERROR',
          issues: formatZodIssues(parsed.error.issues),
        },
        422
      );
    }

    const pet = await dataStore.getPetById(params.id);
    if (!pet || (pet.userId !== auth.session.userId && auth.session.role !== 'ADMIN')) {
      return privateJson({ success: false, error: 'Pet not found' }, 404);
    }

    const input = parsed.data;
    // Prevent cross-device tampering: require pet to have a paired device matching input.deviceId
    if (!pet.deviceId) {
      return privateJson(
        { success: false, error: 'DEVICE_NOT_PAIRED', message: 'กรุณาผูกปลอกคอกับสัตว์เลี้ยงก่อนบันทึก BLE' },
        409
      );
    }
    if (input.deviceId && input.deviceId !== pet.deviceId) {
      return privateJson(
        { success: false, error: 'DEVICE_MISMATCH', message: 'รหัสปลอกคอไม่ตรงกับอุปกรณ์ที่ผูกไว้' },
        403
      );
    }

    const targetDeviceId = pet.deviceId;
    const serverTime = new Date().toISOString();
    const existingDevice = await dataStore.getDeviceById(targetDeviceId);

    // Evaluate previous geofence BEFORE mutating safeZones
    const previousGeofence = pet.latestLocation
      ? evaluateGeofenceSync(pet.safeZones, pet.latestLocation.latitude, pet.latestLocation.longitude)
      : null;

    let activeZones = pet.safeZones;
    if (input.updateSafeZoneCenter && pet.safeZones.length > 0) {
      activeZones = pet.safeZones.map((zone, idx) =>
        idx === 0
          ? {
              ...zone,
              latitude: input.latitude,
              longitude: input.longitude,
              updatedAt: serverTime,
            }
          : zone
      );
      await dataStore.updatePet(pet.id, { safeZones: activeZones });
    }

    const geofence = evaluateGeofenceSync(activeZones, input.latitude, input.longitude);
    const geofenceTransition: LocationEventType | null = previousGeofence
      ? previousGeofence.insideSafeZone && !geofence.insideSafeZone
        ? 'LEFT_ZONE'
        : !previousGeofence.insideSafeZone && geofence.insideSafeZone
          ? 'ENTERED_ZONE'
          : null
      : null;

    const batteryLevel = input.batteryLevel ?? existingDevice?.batteryLevel ?? 100;
    const eventType: LocationEventType = geofenceTransition || 'STOPPED';
    const bluetoothTelemetry = {
      enabled: true,
      beaconName: input.beaconName || existingDevice?.bluetooth?.beaconName || 'PawsCo-8842A',
      deviceMac: input.bleMac || existingDevice?.bluetooth?.deviceMac || existingDevice?.macAddress,
      anchorName: 'เจ้าของ (AirTag BLE Relay)',
      rssi: input.rssi,
      estimatedDistanceMeters: input.estimatedDistanceMeters ?? 1.0,
      nearbyDevicesCount: existingDevice?.bluetooth?.nearbyDevicesCount ?? 1,
    };

    const recorded = await dataStore.recordLocation({
      petId: pet.id,
      deviceId: targetDeviceId,
      messageId: `ble-airtag-${Date.now()}`,
      latitude: input.latitude,
      longitude: input.longitude,
      speed: 0,
      accuracy: input.accuracy ?? 10,
      satellites: 0,
      batteryLevel,
      batteryVoltage: existingDevice?.batteryVoltage,
      signalStrength: existingDevice?.signalStrength ?? 100,
      eventType,
      locationSource: 'BLE',
      bluetooth: bluetoothTelemetry,
      note: `พบปลอกคอ ${bluetoothTelemetry.beaconName} ผ่าน Bluetooth (โหมด AirTag)`,
      timestamp: serverTime,
      receivedAt: serverTime,
    });

    const updatedDevice = await dataStore.updateDevice(targetDeviceId, {
      batteryLevel,
      isOnline: true,
      lastSeenAt: serverTime,
      firmwareVersion: input.firmwareVersion ?? existingDevice?.firmwareVersion,
      networkType: existingDevice?.networkType === 'WIFI' ? 'WIFI' : 'BLUETOOTH',
      locationSource: 'BLE',
      bluetooth: bluetoothTelemetry,
    });

    if (updatedDevice && !dataStore.isPostgres()) {
      await dataStore.updatePet(pet.id, { device: updatedDevice, latestLocation: recorded });
    }

    if (pet.proAlerts) {
      if (geofenceTransition === 'LEFT_ZONE') {
        await dataStore.addAlert({
          userId: pet.userId,
          petId: pet.id,
          petName: pet.name,
          petAvatarUrl: pet.primaryPhotoUrl,
          type: 'ZONE_EXIT',
          title: `${pet.name} ออกนอกพื้นที่ปลอดภัยแล้ว!`,
          message: `ตรวจพบตำแหน่งผ่าน Bluetooth ออกนอกเขตปลอดภัย (${input.latitude.toFixed(5)}, ${input.longitude.toFixed(5)})`,
          severity: 'CRITICAL',
          location: { latitude: input.latitude, longitude: input.longitude },
        });
      } else if (geofenceTransition === 'ENTERED_ZONE') {
        await dataStore.addAlert({
          userId: pet.userId,
          petId: pet.id,
          petName: pet.name,
          petAvatarUrl: pet.primaryPhotoUrl,
          type: 'ZONE_ENTER',
          title: `${pet.name} กลับเข้าพื้นที่ปลอดภัยแล้ว`,
          message: `อยู่ในเขต "${geofence.matchedZones[0]?.name || 'Safe Zone'}" เรียบร้อยแล้ว`,
          severity: 'INFO',
          location: { latitude: input.latitude, longitude: input.longitude },
        });
      }
    }

    return privateJson({
      success: true,
      data: {
        location: recorded,
        device: updatedDevice,
        geofence: {
          ...geofence,
          transition: geofenceTransition,
        },
        serverTime,
      },
    });
  } catch (error) {
    console.error('[POST /api/pets/[id]/ble-sighting]', error);
    return privateJson({ success: false, error: 'ไม่สามารถบันทึกตำแหน่ง BLE ได้' }, 500);
  }
}
