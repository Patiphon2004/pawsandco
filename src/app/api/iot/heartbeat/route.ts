import { dataStore } from '@/lib/data-store';
import {
  evaluateGeofence,
  formatZodIssues,
  getDeviceConfig,
  IOT_PROTOCOL_VERSION,
  iotJson,
  verifyDeviceRequest,
} from '@/lib/iot-api';
import { resolveAutomaticIndoorLocation } from '@/lib/indoor-positioning';
import { iotHeartbeatSchema } from '@/schemas/iot.schema';
import { LocationEventType } from '@/types';

export const dynamic = 'force-dynamic';

/** Keep the device online when GNSS has no fix and no coordinates can be sent. */
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return iotJson({ success: false, error: 'INVALID_JSON' }, 400);
  }

  const parsed = iotHeartbeatSchema.safeParse(body);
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

  const serverTime = new Date().toISOString();
  const pet = await dataStore.getPetByDeviceId(input.deviceId);
  const batteryLevel = input.batteryLevel ?? device.batteryLevel;
  const signalStrength = input.signalStrength ?? device.signalStrength;

  // Automatic zero-click indoor positioning using scanned BLE devices & Wi-Fi APs
  // whenever the collar is indoors without a satellite GPS fix.
  let resolvedIndoor: Awaited<ReturnType<typeof resolveAutomaticIndoorLocation>> = null;
  let recordedIndoorLocation = null;
  let geofenceResult = null;

  if (pet) {
    resolvedIndoor = await resolveAutomaticIndoorLocation({
      deviceId: input.deviceId,
      petId: pet.id,
      bluetooth: input.bluetooth,
      wifiAccessPoints: input.wifiAccessPoints,
    });

    if (resolvedIndoor) {
      const geofence = await evaluateGeofence(pet.id, resolvedIndoor.latitude, resolvedIndoor.longitude);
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
        timestamp: input.sentAt || serverTime,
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

  return iotJson({
    success: true,
    data: {
      acknowledged: true,
      indoorPositionResolved: Boolean(resolvedIndoor),
      indoorMethod: resolvedIndoor?.method ?? null,
      telemetryId: recordedIndoorLocation?.id ?? null,
      geofence: geofenceResult,
      serverTime,
      protocolVersion: IOT_PROTOCOL_VERSION,
      config: await getDeviceConfig(input.deviceId),
    },
  });
}

