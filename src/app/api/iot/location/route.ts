import { dataStore } from '@/lib/data-store';
import {
  formatZodIssues,
  evaluateGeofence,
  getDeviceConfig,
  IOT_PROTOCOL_VERSION,
  iotJson,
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
    return iotJson({
      success: false,
      error: 'INVALID_JSON',
      message: 'Request body must be valid JSON',
    }, 400);
  }

  const parsed = iotLocationSchema.safeParse(body);
  if (!parsed.success) {
    return iotJson({
      success: false,
      error: 'VALIDATION_ERROR',
      issues: formatZodIssues(parsed.error.issues),
    }, 422);
  }

  const input = parsed.data;
  const auth = verifyDeviceRequest(request, input.deviceId);
  if (!auth.ok) return auth.response;

  const device = await dataStore.getDeviceById(input.deviceId);
  if (!device) {
    return iotJson({ success: false, error: 'DEVICE_NOT_FOUND' }, 404);
  }

  const pet = await dataStore.getPetByDeviceId(input.deviceId);
  if (!pet) {
    return iotJson({
      success: false,
      error: 'DEVICE_NOT_PAIRED',
      message: 'Pair this device with a pet before sending telemetry',
    }, 409);
  }

  if (input.petId && input.petId !== pet.id) {
    return iotJson({
      success: false,
      error: 'PAIRING_MISMATCH',
      message: 'The supplied petId is not paired with this device',
    }, 403);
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
          config: await getDeviceConfig(input.deviceId),
        },
      });
    }
  }

  const serverTime = new Date().toISOString();
  const batteryLevel = input.batteryLevel ?? device.batteryLevel;
  const signalStrength = input.signalStrength ?? device.signalStrength;

  // Reject severe cold-start / indoor multipath GPS drift (>100m jumps)
  // and automatically fall back to indoor BLE / Wi-Fi positioning when available.
  let finalLat = input.latitude;
  let finalLng = input.longitude;
  let finalAccuracy = input.accuracy;
  let finalLocationSource = input.locationSource ?? (input.bluetooth?.anchorMac ? 'GPS_BLE' : 'GPS');
  let finalBluetooth = input.bluetooth;
  let finalNote: string | undefined;

  const gpsCheck = isReliableGpsFix({
    locationSource: finalLocationSource,
    satellites: input.satellites,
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
          estimatedDistanceMeters: indoorFallback.estimatedDistanceMeters ?? input.bluetooth?.estimatedDistanceMeters,
        };
      }
    } else {
      // Keep device online via telemetry update, but do not corrupt the map with a bad cold-start fix.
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
          config: await getDeviceConfig(input.deviceId),
        },
      });
    }
  } else if (finalLocationSource === 'GPS' || finalLocationSource === 'GPS_BLE') {
    // Auto-learn nearby BLE & Wi-Fi fingerprints whenever we receive a clean GPS fix
    await learnIndoorFingerprint({
      petId: pet.id,
      latitude: finalLat,
      longitude: finalLng,
      bluetooth: input.bluetooth,
      wifiAccessPoints: input.wifiAccessPoints,
    });
  }

  const geofence = await evaluateGeofence(pet.id, finalLat, finalLng);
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
  const eventType: LocationEventType = input.eventType
    || geofenceTransition
    || (batteryLevel <= 20 ? 'LOW_BATTERY' : (input.speed ?? 0) > 0.5 ? 'MOVING' : 'STOPPED');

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
    timestamp: input.sentAt || serverTime,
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
    await dataStore.addAlert({
      userId: pet.userId,
      petId: pet.id,
      petName: pet.name,
      petAvatarUrl: pet.primaryPhotoUrl,
      type: 'LOW_BATTERY',
      title: `แบตเตอรี่ปลอกคอ ${pet.name} ต่ำ (${batteryLevel}%)`,
      message: 'กรุณานำอุปกรณ์ปลอกคอไปชาร์จแบตเตอรี่',
      severity: 'WARNING',
    }, 30 * 60 * 1000);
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
      config: await getDeviceConfig(input.deviceId),
    },
  });
}
