import 'server-only';

import { createHash, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import { dataStore } from '@/lib/data-store';
import { calculateDistanceMeters } from '@/lib/utils';
import type { Device, SafeZone } from '@/types';

export const IOT_PROTOCOL_VERSION = '1.0';

type DeviceAuthResult =
  | { ok: true }
  | { ok: false; response: NextResponse };

export function iotJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'X-IoT-Protocol-Version': IOT_PROTOCOL_VERSION,
    },
  });
}

function parseDeviceKeys(): Map<string, string> {
  const configured = process.env.IOT_DEVICE_KEYS || '';
  const entries = configured
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.indexOf(':');
      return separator > 0
        ? ([entry.slice(0, separator).trim(), entry.slice(separator + 1).trim()] as const)
        : (['', ''] as const);
    })
    .filter(([id, key]) => Boolean(id && key));

  return new Map(entries);
}

/**
 * Server-only lookup for admin diagnostics / test bench. Never ship this to client bundles.
 */
export function getConfiguredDeviceKey(deviceId: string): string | undefined {
  return parseDeviceKeys().get(deviceId);
}

function safeEqual(left: string, right: string): boolean {
  // Compare fixed-length SHA-256 digests so timing never leaks secret length
  const leftDigest = createHash('sha256').update(left).digest();
  const rightDigest = createHash('sha256').update(right).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

export function verifyDeviceRequest(request: Request, deviceId: string): DeviceAuthResult {
  const expectedKey = parseDeviceKeys().get(deviceId);
  const authorization = request.headers.get('authorization');
  const suppliedKey =
    request.headers.get('x-device-key') ||
    (authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '');

  // Uniform 401 prevents enumerating which deviceIds are provisioned
  if (!expectedKey || !suppliedKey || !safeEqual(suppliedKey, expectedKey)) {
    return {
      ok: false,
      response: iotJson(
        {
          success: false,
          error: 'UNAUTHORIZED_DEVICE',
          message: 'A valid X-Device-Key or Bearer token is required',
        },
        401
      ),
    };
  }

  return { ok: true };
}

/**
 * Clamp untrusted device `sentAt` timestamps against excessive future clock skew
 * so a corrupted or spoofed future date cannot freeze `latestLocation`.
 */
export function normalizeTelemetryTimestamp(sentAt: string | undefined, serverTimeIso: string): string {
  if (!sentAt) return serverTimeIso;
  const parsedMs = new Date(sentAt).getTime();
  const serverMs = new Date(serverTimeIso).getTime();
  if (!Number.isFinite(parsedMs)) return serverTimeIso;

  const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000; // 5 minutes
  const MAX_PAST_SKEW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days (offline queue replay)

  if (parsedMs > serverMs + MAX_FUTURE_SKEW_MS || parsedMs < serverMs - MAX_PAST_SKEW_MS) {
    return serverTimeIso;
  }
  return new Date(parsedMs).toISOString();
}

export async function getDeviceConfig(
  deviceId: string,
  preloaded?: {
    device?: Device | null;
    pet?: { id: string; isLost: boolean; safeZones: SafeZone[] } | null;
  }
) {
  const device = preloaded?.device !== undefined ? preloaded.device : await dataStore.getDeviceById(deviceId);
  if (!device) return null;

  const pet =
    preloaded?.pet !== undefined
      ? preloaded.pet
      : await dataStore.getPetForTelemetry(deviceId);

  return {
    deviceId,
    pairedPetId: pet?.id || null,
    updateIntervalSeconds: device.updateIntervalSeconds,
    heartbeatIntervalSeconds: device.powerSaveMode ? 300 : 60,
    powerSaveMode: device.powerSaveMode,
    sosActive: pet?.isLost || false,
    safeZones: (pet?.safeZones || [])
      .filter((zone) => zone.isActive)
      .map((zone) => ({
        id: zone.id,
        name: zone.name,
        latitude: zone.latitude,
        longitude: zone.longitude,
        radiusMeters: zone.radius,
      })),
  };
}

export function evaluateGeofenceSync(
  zones: SafeZone[],
  latitude: number,
  longitude: number
) {
  const activeZones = zones.filter((zone) => zone.isActive);
  const matchedZones = activeZones
    .map((zone) => ({
      id: zone.id,
      name: zone.name,
      distanceMeters: calculateDistanceMeters(latitude, longitude, zone.latitude, zone.longitude),
      radiusMeters: zone.radius,
    }))
    .filter((zone) => zone.distanceMeters <= zone.radiusMeters)
    .sort((left, right) => left.distanceMeters - right.distanceMeters);

  return {
    insideSafeZone: matchedZones.length > 0,
    matchedZones,
  };
}

export async function evaluateGeofence(
  petId: string,
  latitude: number,
  longitude: number,
  preloadedZones?: SafeZone[]
) {
  const zones = preloadedZones ?? (await dataStore.getSafeZonesByPetId(petId));
  return evaluateGeofenceSync(zones, latitude, longitude);
}

export function formatZodIssues(issues: Array<{ path: Array<string | number>; message: string }>) {
  return issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}
