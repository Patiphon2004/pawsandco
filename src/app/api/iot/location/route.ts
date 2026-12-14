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
import {
  isReliableGpsFix,
  learnIndoorFingerprint,
  resolveAutomaticIndoorLocation,
} from '@/lib/indoor-positioning';
import { iotLocationSchema } from '@/schemas/iot.schema';
import { LocationEventType } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Hardware ingest endpoint for the LILYGO T-SIM7080G-S3.
 * Authentication: X-Device-Key or Authorization: Bearer <device-key>.
 */
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return iotJson(
      {
        success: false,
        error: 'INVALID_JSON',
        message: 'Request body must be valid JSON',
      },
      400
    );
  }

  const parsed = iotLocationSchema.safeParse(body);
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

  if (!pet) {
    return iotJson(
      {
        success: false,
        error: 'DEVICE_NOT_PAIRED',
        message: 'Pair this device with a pet before sending telemetry',
      },
      409
    );
  }

  if (input.petId && input.petId !== pet.id) {
    return iotJson(
      {
        success: false,
        error: 'PAIRING_MISMATCH',
        message: 'The supplied petId is not paired with this device',
      },
      403
    );
  }

  if (input.messageId) {
    const existing = await dataStore.getLocationByMessageId(input.deviceId, input.messageId);
    if (existing) {
      return iotJson({
        success: true,
        data: {
          accepted: true,
          duplicate: true,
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

  let finalLat = input.latitude;
  let finalLng = input.longitude;
  let finalAccuracy = input.accuracy;
  let finalLocationSource = input.locationSource ?? (input.bluetooth?.anchorMac ? 'GPS_BLE' : 'GPS');
  let finalBluetooth = input.bluetooth;
  let finalNote: string | undefined;

  const gpsCheck = isReliableGpsFix({
    locationSource: finalLocationSource,
    latitude: input.latitude,
    longitude: input.longitude,
    satellites: input.satellites,
    hdop: input.hdop,
    altitude: input.altitude,
    accuracy: input.accuracy,
  });

  if (!gpsCheck.ok) {
    const indoorFallback = await resolveAutomaticIndoorLocation({
      deviceId: input.deviceId,
      petId: pet.id,
      bluetooth: input.bluetooth,
      wifiAccessPoints: input.wifiAccessPoints,
    });

    if (indoorFallback) {
      finalLat = indoorFallback.latitude;
      finalLng = indoorFallback.longitude;
      finalAccuracy = indoorFallback.accuracy;
      finalLocationSource = indoorFallback.locationSource;
      finalNote = `${indoorFallback.label} (กรองพิกัด GPS เริ่มต้นที่คลาดเคลื่อนออกอัตโนมัติ)`;
      if (indoorFallback.locationSource === 'BLE') {
        finalBluetooth = {
          ...input.bluetooth,
          enabled: true,
          anchorName: indoorFallback.label,
          anchorMac: indoorFallback.matchedMac ?? input.bluetooth?.anchorMac,
          rssi: indoorFallback.rssi ?? input.bluetooth?.rssi,
          estimatedDistanceMeters:
            indoorFallback.estimatedDistanceMeters ?? input.bluetooth?.estimatedDistanceMeters,
        };
      }
    } else {
      const updatedDevice = await dataStore.updateDevice(input.deviceId, {
        batteryLevel,
        batteryVoltage: input.batteryVoltage ?? device.batteryVoltage,
        signalStrength,
        isOnline: true,
        lastSeenAt: serverTime,
        firmwareVersion: input.firmwareVersion ?? device.firmwareVersion,
        networkType: input.networkType ?? device.networkType,
        gpsStatus: 'SEARCHING',
        bluetooth: input.bluetooth ?? device.bluetooth,
      });
      if (updatedDevice && !dataStore.isPostgres()) {
        await dataStore.updatePet(pet.id, { device: updatedDevice });
      }

      return iotJson({
        success: true,
        data: {
          accepted: true,
          duplicate: false,
          ignoredWeakGpsFix: true,
          reason: gpsCheck.reason,
          pairedPetId: pet.id,
          serverTime,
          protocolVersion: IOT_PROTOCOL_VERSION,
          config: await getDeviceConfig(input.deviceId, { device: updatedDevice || device, pet }),
        },
      });
    }
  } else if (finalLocationSource === 'GPS' || finalLocationSource === 'GPS_BLE') {
    await learnIndoorFingerprint({
      petId: pet.id,
      latitude: finalLat,
      longitude: finalLng,
      bluetooth: input.bluetooth,
      wifiAccessPoints: input.wifiAccessPoints,
      preloadedZones: pet.safeZones,
    });
  }

  const geofence = evaluateGeofenceSync(pet.safeZones, finalLat, finalLng);
  const previousGeofence = pet.latestLocation
    ? evaluateGeofenceSync(pet.safeZones, pet.latestLocation.latitude, pet.latestLocation.longitude)
    : null;
  const geofenceTransition: LocationEventType | null = previousGeofence
    ? previousGeofence.insideSafeZone && !geofence.insideSafeZone
      ? 'LEFT_ZONE'
      : !previousGeofence.insideSafeZone && geofence.insideSafeZone
        ? 'ENTERED_ZONE'
        : null
    : null;

  // Never allow routine client eventType to mask server-computed geofence transitions
  const eventType: LocationEventType =
    input.eventType === 'SOS_TRIGGERED'
      ? 'SOS_TRIGGERED'
      : geofenceTransition ||
        input.eventType ||
        (batteryLevel <= 20 ? 'LOW_BATTERY' : (input.speed ?? 0) > 0.5 ? 'MOVING' : 'STOPPED');

  const recorded = await dataStore.recordLocation({
    petId: pet.id,
    deviceId: input.deviceId,
    messageId: input.messageId,
    sequence: input.sequence,
    latitude: finalLat,
    longitude: finalLng,
    altitude: input.altitude,
    speed: input.speed,
    heading: input.heading,
    accuracy: finalAccuracy,
    satellites: input.satellites,
    hdop: input.hdop,
    batteryLevel,
    batteryVoltage: input.batteryVoltage,
    signalStrength,
    eventType,
    locationSource: finalLocationSource,
    bluetooth: finalBluetooth,
    note: finalNote,
    timestamp: effectiveTimestamp,
    receivedAt: serverTime,
  });

  const updatedDevice = await dataStore.updateDevice(input.deviceId, {
    batteryLevel,
    batteryVoltage: input.batteryVoltage ?? device.batteryVoltage,
    signalStrength,
    isOnline: true,
    lastSeenAt: serverTime,
    firmwareVersion: input.firmwareVersion ?? device.firmwareVersion,
    networkType: input.networkType ?? device.networkType,
    gpsStatus: input.gpsStatus ?? 'FIX_3D',
    locationSource: finalLocationSource,
    bluetooth: finalBluetooth ?? device.bluetooth,
  });

  if (updatedDevice && !dataStore.isPostgres()) {
    await dataStore.updatePet(pet.id, { device: updatedDevice, latestLocation: recorded });
  }

  // Record real event-driven alerts
  if (eventType === 'SOS_TRIGGERED') {
    await dataStore.addAlert(
      {
        userId: pet.userId,
        petId: pet.id,
        petName: pet.name,
        petAvatarUrl: pet.primaryPhotoUrl,
        type: 'SOS',
        title: `สัญญาณฉุกเฉิน SOS จากปลอกคอของ ${pet.name}!`,
        message: `ตำแหน่งล่าสุด (${finalLat.toFixed(5)}, ${finalLng.toFixed(5)})`,
        severity: 'CRITICAL',
        location: { latitude: finalLat, longitude: finalLng },
      },
      2 * 60 * 1000
    );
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
        message: `ตรวจพบพิกัดล่าสุดออกนอกเขตปลอดภัยที่ตั้งไว้ (${finalLat.toFixed(5)}, ${finalLng.toFixed(5)})`,
        severity: 'CRITICAL',
        location: { latitude: finalLat, longitude: finalLng },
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
        location: { latitude: finalLat, longitude: finalLng },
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
      accepted: true,
      duplicate: false,
      telemetryId: recorded.id,
      pairedPetId: pet.id,
      serverTime,
      protocolVersion: IOT_PROTOCOL_VERSION,
      geofence: {
        ...geofence,
        transition: geofenceTransition,
      },
      config: await getDeviceConfig(input.deviceId, { device: updatedDevice || device, pet }),
    },
  });
}
