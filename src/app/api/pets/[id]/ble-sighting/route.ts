import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { dataStore } from '@/lib/data-store';
import { verifyJWT } from '@/lib/auth';
import { evaluateGeofence, formatZodIssues } from '@/lib/iot-api';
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

async function getUserId() {
  const token = cookies().get('paws_auth_token')?.value;
  if (!token) return 'usr_demo_01';
  const payload = await verifyJWT(token);
  return payload?.userId || 'usr_demo_01';
}

/**
 * AirTag-style Bluetooth sighting endpoint:
 * When the owner's browser/phone detects the Paws&Co. ESP32-S3 collar over Web Bluetooth,
 * it relays the browser/phone's current coordinates to pinpoint the collar on the map.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: 'INVALID_JSON', message: 'ข้อมูล JSON ไม่ถูกต้อง' },
      { status: 400 }
    );
  }

  const parsed = bleSightingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: 'VALIDATION_ERROR',
        issues: formatZodIssues(parsed.error.issues),
      },
      { status: 422 }
    );
  }

  const pet = await dataStore.getPetById(params.id);
  const userId = await getUserId();
  if (!pet || pet.userId !== userId) {
    return NextResponse.json({ success: false, error: 'Pet not found' }, { status: 404 });
  }

  const input = parsed.data;
  const serverTime = new Date().toISOString();
  const targetDeviceId = pet.deviceId || input.deviceId || 'dev_lilygo_01';
  const existingDevice = await dataStore.getDeviceById(targetDeviceId);

  // Optionally center the primary Safe Zone on the first real AirTag location if requested
  if (input.updateSafeZoneCenter && pet.safeZones.length > 0) {
    const updatedZones = pet.safeZones.map((zone, idx) =>
      idx === 0
        ? {
            ...zone,
            latitude: input.latitude,
            longitude: input.longitude,
            updatedAt: serverTime,
          }
        : zone
    );
    await dataStore.updatePet(pet.id, { safeZones: updatedZones });
  }

  const geofence = await evaluateGeofence(pet.id, input.latitude, input.longitude);
  const previousGeofence = pet.latestLocation
    ? await evaluateGeofence(pet.id, pet.latestLocation.latitude, pet.latestLocation.longitude)
    : null;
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

  return NextResponse.json({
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
}
