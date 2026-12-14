import { dataStore } from '@/lib/data-store';
import {
  evaluateGeofenceSync,
  formatZodIssues,
  getDeviceConfig,
  IOT_PROTOCOL_VERSION,
  iotJson,
  normalizeTelemetryTimestamp,
  verifyDeviceRequest,
} from '@/lib/iot-api';
import { resolveAutomaticIndoorLocation } from '@/lib/indoor-positioning';
import { iotHeartbeatSchema } from '@/schemas/iot.schema';
import { LocationEventType } from '@/types';

export const dynamic = 'force-dynamic';

/** Keep the device online when GNSS has no fix and resolve automatic indoor positioning. */
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return iotJson({ success: false, error: 'INVALID_JSON' }, 400);
  }

  const parsed = iotHeartbeatSchema.safeParse(body);
  if (!parsed.success) {
    return iotJson(
      {
        success: false,
        error: 'VALIDATION_ERROR',
        issues: formatZodIssues(parsed.error.issues),
      },
      422
    );
  }

  const input = parsed.data;
  const auth = verifyDeviceRequest(request, input.deviceId);
  if (!auth.ok) return auth.response;

  const [device, pet] = await Promise.all([
    dataStore.getDeviceById(input.deviceId),
    dataStore.getPetForTelemetry(input.deviceId),
  ]);

  if (!device) {
    return iotJson({ success: false, error: 'DEVICE_NOT_FOUND' }, 404);
  }

  // Idempotency guard for heartbeat indoor location records
  if (input.messageId) {
    const existing = await dataStore.getLocationByMessageId(input.deviceId, input.messageId);
    if (existing) {
      return iotJson({
        success: true,
        data: {
          acknowledged: true,
          duplicate: true,
          indoorPositionResolved: true,
          telemetryId: existing.id,
          serverTime: new Date().toISOString(),
          protocolVersion: IOT_PROTOCOL_VERSION,
          config: await getDeviceConfig(input.deviceId, { device, pet }),
        },
      });
    }
  }

  const serverTime = new Date().toISOString();
  const effectiveTimestamp = normalizeTelemetryTimestamp(input.sentAt, serverTime);
  const batteryLevel = input.batteryLevel ?? device.batteryLevel;
  const signalStrength = input.signalStrength ?? device.signalStrength;

  let resolvedIndoor: Awaited<ReturnType<typeof resolveAutomaticIndoorLocation>> = null;
  let recordedIndoorLocation = null;
  let geofenceResult = null;
  let geofenceTransition: LocationEventType | null = null;

  if (pet) {
    resolvedIndoor = await resolveAutomaticIndoorLocation({
      deviceId: input.deviceId,
      petId: pet.id,
      bluetooth: input.bluetooth,
      wifiAccessPoints: input.wifiAccessPoints,
    });

    if (resolvedIndoor) {
      const geofence = evaluateGeofenceSync(
        pet.safeZones,
        resolvedIndoor.latitude,
        resolvedIndoor.longitude
      );
      const previousGeofence = pet.latestLocation
        ? evaluateGeofenceSync(pet.safeZones, pet.latestLocation.latitude, pet.latestLocation.longitude)
        : null;
      geofenceTransition = previousGeofence
        ? previousGeofence.insideSafeZone && !geofence.insideSafeZone
          ? 'LEFT_ZONE'
          : !previousGeofence.insideSafeZone && geofence.insideSafeZone
            ? 'ENTERED_ZONE'
            : null
        : null;

      const eventType: LocationEventType =
        geofenceTransition || (batteryLevel <= 20 ? 'LOW_BATTERY' : 'STOPPED');

      const mergedBluetooth = {
        ...input.bluetooth,
        enabled: true,
        ...(resolvedIndoor.locationSource === 'BLE'
          ? {
              anchorName: resolvedIndoor.label,
              anchorMac: resolvedIndoor.matchedMac ?? input.bluetooth?.anchorMac,
              rssi: resolvedIndoor.rssi ?? input.bluetooth?.rssi,
              estimatedDistanceMeters:
                resolvedIndoor.estimatedDistanceMeters ?? input.bluetooth?.estimatedDistanceMeters,
            }
          : {}),
      };

      recordedIndoorLocation = await dataStore.recordLocation({
        petId: pet.id,
        deviceId: input.deviceId,
        messageId: input.messageId,
        sequence: input.sequence,
        latitude: resolvedIndoor.latitude,
        longitude: resolvedIndoor.longitude,
        speed: 0,
        accuracy: resolvedIndoor.accuracy,
        satellites: 0,
        batteryLevel,
        batteryVoltage: input.batteryVoltage ?? device.batteryVoltage,
        signalStrength,
        eventType,
        locationSource: resolvedIndoor.locationSource,
        bluetooth: mergedBluetooth,
        note: resolvedIndoor.label,
        timestamp: effectiveTimestamp,
        receivedAt: serverTime,
      });

      geofenceResult = {
        ...geofence,
        transition: geofenceTransition,
      };
    }
  }

  const updatedDevice = await dataStore.updateDevice(input.deviceId, {
    batteryLevel,
    batteryVoltage: input.batteryVoltage ?? device.batteryVoltage,
    signalStrength,
    isOnline: true,
    lastSeenAt: serverTime,
    firmwareVersion: input.firmwareVersion ?? device.firmwareVersion,
    networkType: input.networkType ?? device.networkType,
    gpsStatus: input.gpsStatus ?? device.gpsStatus,
    locationSource: resolvedIndoor?.locationSource ?? input.locationSource ?? device.locationSource,
    bluetooth: recordedIndoorLocation?.bluetooth ?? input.bluetooth ?? device.bluetooth,
  });

  if (pet && updatedDevice && !dataStore.isPostgres()) {
    await dataStore.updatePet(pet.id, {
      device: updatedDevice,
      ...(recordedIndoorLocation ? { latestLocation: recordedIndoorLocation } : {}),
    });
  }

  // Persist geofence & low-battery alerts on indoor heartbeats too
  if (pet && pet.proAlerts) {
    if (resolvedIndoor && geofenceTransition === 'LEFT_ZONE') {
      await dataStore.addAlert({
        userId: pet.userId,
        petId: pet.id,
        petName: pet.name,
        petAvatarUrl: pet.primaryPhotoUrl,
        type: 'ZONE_EXIT',
        title: `${pet.name} ออกนอกพื้นที่ปลอดภัยแล้ว!`,
        message: `ตรวจพบตำแหน่งในอาคาร (${resolvedIndoor.label}) นอกเขตปลอดภัยที่ตั้งไว้`,
        severity: 'CRITICAL',
        location: { latitude: resolvedIndoor.latitude, longitude: resolvedIndoor.longitude },
      });
    } else if (resolvedIndoor && geofenceTransition === 'ENTERED_ZONE') {
      await dataStore.addAlert({
        userId: pet.userId,
        petId: pet.id,
        petName: pet.name,
        petAvatarUrl: pet.primaryPhotoUrl,
        type: 'ZONE_ENTER',
        title: `${pet.name} กลับเข้าพื้นที่ปลอดภัยแล้ว`,
        message: `อยู่ในเขต "${geofenceResult?.matchedZones[0]?.name || 'Safe Zone'}" เรียบร้อยแล้ว`,
        severity: 'INFO',
        location: { latitude: resolvedIndoor.latitude, longitude: resolvedIndoor.longitude },
      });
    }

    if (batteryLevel <= 20) {
      await dataStore.addAlert(
        {
          userId: pet.userId,
          petId: pet.id,
          petName: pet.name,
          petAvatarUrl: pet.primaryPhotoUrl,
          type: 'LOW_BATTERY',
          title: `แบตเตอรี่ปลอกคอ ${pet.name} ต่ำ (${batteryLevel}%)`,
          message: 'กรุณานำอุปกรณ์ปลอกคอไปชาร์จแบตเตอรี่',
          severity: 'WARNING',
        },
        30 * 60 * 1000
      );
    }
  }

  return iotJson({
    success: true,
    data: {
      acknowledged: true,
      duplicate: false,
      indoorPositionResolved: Boolean(resolvedIndoor),
      indoorMethod: resolvedIndoor?.method ?? null,
      telemetryId: recordedIndoorLocation?.id ?? null,
      geofence: geofenceResult,
      serverTime,
      protocolVersion: IOT_PROTOCOL_VERSION,
      config: await getDeviceConfig(input.deviceId, { device: updatedDevice || device, pet }),
    },
  });
}
