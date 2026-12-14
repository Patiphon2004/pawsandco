import 'server-only';

import { dataStore } from '@/lib/data-store';
import { calculateDistanceMeters } from '@/lib/utils';
import type {
  BluetoothTelemetry,
  LocationSource,
  NearbyBleDevice,
  SafeZone,
  WifiAccessPoint,
} from '@/types';

export interface ResolvedIndoorLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  locationSource: LocationSource;
  method: 'STATIC_BLE_ANCHOR' | 'LEARNED_BLE_ANCHOR' | 'LEARNED_WIFI_FINGERPRINT' | 'GOOGLE_WIFI_GEO' | 'UNWIREDLABS_WIFI_GEO';
  label: string;
  matchedMac?: string;
  rssi?: number;
  estimatedDistanceMeters?: number;
}

interface StaticBleAnchor {
  mac: string;
  latitude: number;
  longitude: number;
  label: string;
}

interface GeoCacheEntry {
  key: string;
  expiresAt: number;
  result: ResolvedIndoorLocation;
}

const MAX_GEO_CACHE_ENTRIES = 200;
const externalGeoCache = new Map<string, GeoCacheEntry>();

function normalizeMac(mac?: string): string {
  return (mac || '').trim().toLowerCase();
}

/**
 * Detect locally-administered / randomized BLE MACs (bit 1 of the first octet set,
 * i.e. second hex nibble is 2, 3, 6, 7, a, b, e, or f — typical of modern phones).
 */
function isRandomizedMac(mac: string): boolean {
  const clean = mac.replace(/[^0-9a-f]/gi, '');
  if (clean.length < 2) return true;
  const firstOctet = parseInt(clean.slice(0, 2), 16);
  if (!Number.isFinite(firstOctet)) return true;
  return (firstOctet & 0x02) !== 0;
}

export function estimateBleDistanceMeters(rssi: number, txPowerAt1m = -59, pathLossExp = 2.5): number {
  if (!Number.isFinite(rssi) || rssi >= 0 || rssi <= -120) return 3.0;
  const ratio = (txPowerAt1m - rssi) / (10 * pathLossExp);
  const dist = Math.pow(10, ratio);
  return Math.round(Math.min(Math.max(dist, 0.3), 100) * 10) / 10;
}

/**
 * Filter out unreliable cold-start, null-island, zero-satellite, or severe indoor-multipath GPS fixes.
 */
export function isReliableGpsFix(input: {
  locationSource?: LocationSource;
  latitude?: number;
  longitude?: number;
  satellites?: number;
  hdop?: number;
  altitude?: number;
  accuracy?: number;
}): { ok: boolean; reason?: string } {
  // BLE or Wi-Fi indoor positions are intentionally zero-satellite fixes.
  if (input.locationSource === 'BLE' || input.locationSource === 'WIFI') {
    return { ok: true };
  }

  // Reject Null Island (0, 0) uninitialized GPS fixes
  if (
    typeof input.latitude === 'number' &&
    typeof input.longitude === 'number' &&
    Math.abs(input.latitude) < 0.0001 &&
    Math.abs(input.longitude) < 0.0001
  ) {
    return { ok: false, reason: 'Invalid uninitialized (0, 0) GPS coordinate' };
  }

  if (typeof input.altitude === 'number' && (input.altitude < -35 || input.altitude > 6000)) {
    return { ok: false, reason: `Implausible GPS altitude (${input.altitude}m)` };
  }

  // Explicitly reject 0..3 satellites (previously satellites === 0 bypassed the check!)
  if (typeof input.satellites === 'number' && input.satellites < 4) {
    return {
      ok: false,
      reason: `Insufficient GPS satellites (${input.satellites} sats; minimum 4 required)`,
    };
  }

  if (typeof input.hdop === 'number' && input.hdop > 8) {
    return { ok: false, reason: `Poor GPS HDOP (${input.hdop})` };
  }

  if (typeof input.satellites === 'number' && input.satellites < 5) {
    if (
      (typeof input.accuracy === 'number' && input.accuracy > 25) ||
      (typeof input.altitude === 'number' && input.altitude < -15)
    ) {
      return {
        ok: false,
        reason: `Weak cold-start GPS fix (${input.satellites} sats, acc=${input.accuracy ?? 'n/a'}m, alt=${input.altitude ?? 'n/a'}m)`,
      };
    }
  }

  if (typeof input.accuracy === 'number' && input.accuracy > 80) {
    return { ok: false, reason: `Excessive GPS horizontal error (${input.accuracy}m)` };
  }

  return { ok: true };
}

/**
 * Parse optional static BLE anchors from env:
 * INDOOR_BLE_ANCHORS="aa:bb:cc:dd:ee:01|13.7314|100.5590|Home Living Room,..."
 */
function parseStaticBleAnchors(): StaticBleAnchor[] {
  const raw = process.env.INDOOR_BLE_ANCHORS || '';
  if (!raw.trim()) return [];

  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [mac, latStr, lngStr, ...labelParts] = entry.split('|');
      const latitude = Number(latStr);
      const longitude = Number(lngStr);
      if (!mac || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      return {
        mac: normalizeMac(mac),
        latitude,
        longitude,
        label: labelParts.join('|').trim() || 'Indoor BLE Anchor',
      };
    })
    .filter((item): item is StaticBleAnchor => item !== null);
}

/**
 * Automatically learn strong stationary BLE & Wi-Fi fingerprints whenever the collar gets a reliable GPS fix.
 * Uses tight 40m clustering so fingerprints from kilometers apart never poison a single Safe Zone anchor.
 */
export async function learnIndoorFingerprint(params: {
  petId: string;
  latitude: number;
  longitude: number;
  bluetooth?: BluetoothTelemetry;
  wifiAccessPoints?: WifiAccessPoint[];
  preloadedZones?: SafeZone[];
}): Promise<void> {
  const strongBleMacs: string[] = [];
  if (params.bluetooth?.anchorMac && (params.bluetooth.rssi ?? -99) >= -78) {
    const mac = normalizeMac(params.bluetooth.anchorMac);
    if (mac && !isRandomizedMac(mac)) {
      strongBleMacs.push(mac);
    }
  }
  for (const dev of params.bluetooth?.nearbyDevices || []) {
    if (dev.rssi >= -78) {
      const mac = normalizeMac(dev.mac);
      if (mac && !isRandomizedMac(mac)) {
        strongBleMacs.push(mac);
      }
    }
  }

  const strongWifiBssids = (params.wifiAccessPoints || [])
    .filter((ap) => ap.signalStrength >= -82)
    .map((ap) => normalizeMac(ap.macAddress))
    .filter(Boolean);

  if (strongBleMacs.length === 0 && strongWifiBssids.length === 0) return;

  // First check if an existing learned anchor is within 40m (tight building-level cluster)
  const existingAnchors = await dataStore.getIndoorAnchorsByPetId(params.petId);
  let label = `จุดที่เรียนรู้ (${params.latitude.toFixed(4)}, ${params.longitude.toFixed(4)})`;
  let targetLat = params.latitude;
  let targetLng = params.longitude;
  let matchedExisting = false;

  for (const existing of existingAnchors) {
    const dist = calculateDistanceMeters(params.latitude, params.longitude, existing.latitude, existing.longitude);
    if (dist <= 40) {
      label = existing.label;
      // Smooth rolling centroid instead of abruptly overwriting with one GPS sample
      targetLat = (existing.latitude * 0.7) + (params.latitude * 0.3);
      targetLng = (existing.longitude * 0.7) + (params.longitude * 0.3);
      matchedExisting = true;
      break;
    }
  }

  // Only label after a Safe Zone when within <= 80m of the Safe Zone center (never 5km!)
  if (!matchedExisting) {
    const zones = (params.preloadedZones ?? (await dataStore.getSafeZonesByPetId(params.petId))).filter(
      (z) => z.isActive
    );
    for (const zone of zones) {
      const dist = calculateDistanceMeters(params.latitude, params.longitude, zone.latitude, zone.longitude);
      if (dist <= Math.min(zone.radius, 80)) {
        label = zone.name;
        break;
      }
    }
  }

  await dataStore.upsertIndoorAnchor({
    petId: params.petId,
    label,
    latitude: targetLat,
    longitude: targetLng,
    bleMacs: strongBleMacs,
    wifiBssids: strongWifiBssids,
  });
}

async function resolveViaGoogleGeolocation(
  wifiAccessPoints: WifiAccessPoint[]
): Promise<ResolvedIndoorLocation | null> {
  const apiKey = process.env.GOOGLE_GEOLOCATION_API_KEY?.trim();
  if (!apiKey || wifiAccessPoints.length < 2) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(
      `https://www.googleapis.com/geolocation/v1/geolocate?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          considerIp: false,
          wifiAccessPoints: wifiAccessPoints.slice(0, 12).map((ap) => ({
            macAddress: ap.macAddress.toUpperCase(),
            signalStrength: Math.round(ap.signalStrength),
            ...(ap.channel ? { channel: ap.channel } : {}),
          })),
        }),
      }
    );

    if (!response.ok) {
      console.warn(`[IndoorGeo] Google Geolocation HTTP ${response.status}`);
      return null;
    }
    const data = (await response.json()) as {
      location?: { lat?: number; lng?: number };
      accuracy?: number;
    };

    if (
      typeof data.location?.lat === 'number' &&
      typeof data.location?.lng === 'number'
    ) {
      return {
        latitude: data.location.lat,
        longitude: data.location.lng,
        accuracy: Math.round(Math.min(Math.max(data.accuracy ?? 30, 5), 250)),
        locationSource: 'WIFI',
        method: 'GOOGLE_WIFI_GEO',
        label: 'Wi-Fi ในอาคาร (Google Geolocation)',
        matchedMac: wifiAccessPoints[0]?.macAddress,
        rssi: wifiAccessPoints[0]?.signalStrength,
      };
    }
    return null;
  } catch (err) {
    console.warn('[IndoorGeo] Google Geolocation failed:', err instanceof Error ? err.message : 'unknown');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveViaUnwiredLabs(
  wifiAccessPoints: WifiAccessPoint[]
): Promise<ResolvedIndoorLocation | null> {
  const token = process.env.UNWIREDLABS_API_KEY?.trim();
  if (!token || wifiAccessPoints.length < 2) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch('https://us1.unwiredlabs.com/v2/process.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        token,
        wifi: wifiAccessPoints.slice(0, 12).map((ap) => ({
          bssid: ap.macAddress.toUpperCase(),
          signal: Math.round(ap.signalStrength),
          ...(ap.channel ? { channel: ap.channel } : {}),
        })),
        address: 0,
      }),
    });

    if (!response.ok) {
      console.warn(`[IndoorGeo] UnwiredLabs HTTP ${response.status}`);
      return null;
    }
    const data = (await response.json()) as {
      status?: string;
      lat?: number;
      lon?: number;
      accuracy?: number;
    };

    if (
      data.status === 'ok' &&
      typeof data.lat === 'number' &&
      typeof data.lon === 'number'
    ) {
      return {
        latitude: data.lat,
        longitude: data.lon,
        accuracy: Math.round(Math.min(Math.max(data.accuracy ?? 35, 8), 300)),
        locationSource: 'WIFI',
        method: 'UNWIREDLABS_WIFI_GEO',
        label: 'Wi-Fi ในอาคาร (UnwiredLabs)',
        matchedMac: wifiAccessPoints[0]?.macAddress,
        rssi: wifiAccessPoints[0]?.signalStrength,
      };
    }
    return null;
  } catch (err) {
    console.warn('[IndoorGeo] UnwiredLabs failed:', err instanceof Error ? err.message : 'unknown');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Automatic Zero-Click Indoor Positioning Resolver:
 * 1. Static BLE Anchors (from INDOOR_BLE_ANCHORS env)
 * 2. Auto-learned Wi-Fi BSSID Fingerprints (higher stationary reliability indoors)
 * 3. Auto-learned static-MAC BLE Anchors
 * 4. External Wi-Fi Geolocation API (Google / UnwiredLabs)
 */
export async function resolveAutomaticIndoorLocation(params: {
  deviceId: string;
  petId: string;
  bluetooth?: BluetoothTelemetry;
  wifiAccessPoints?: WifiAccessPoint[];
}): Promise<ResolvedIndoorLocation | null> {
  const bleCandidates: NearbyBleDevice[] = [];
  if (params.bluetooth?.nearbyDevices?.length) {
    bleCandidates.push(...params.bluetooth.nearbyDevices);
  }
  if (params.bluetooth?.anchorMac && typeof params.bluetooth.rssi === 'number') {
    bleCandidates.push({
      mac: params.bluetooth.anchorMac,
      name: params.bluetooth.anchorName,
      rssi: params.bluetooth.rssi,
    });
  }

  bleCandidates.sort((a, b) => b.rssi - a.rssi);

  // 1) Check Static Env BLE Anchors
  const staticAnchors = parseStaticBleAnchors();
  for (const ble of bleCandidates) {
    const mac = normalizeMac(ble.mac);
    const matched = staticAnchors.find((anchor) => anchor.mac === mac);
    if (matched) {
      const dist = estimateBleDistanceMeters(ble.rssi);
      return {
        latitude: matched.latitude,
        longitude: matched.longitude,
        accuracy: Math.max(2, Math.round(dist)),
        locationSource: 'BLE',
        method: 'STATIC_BLE_ANCHOR',
        label: matched.label,
        matchedMac: mac,
        rssi: ble.rssi,
        estimatedDistanceMeters: dist,
      };
    }
  }

  const learnedAnchors = await dataStore.getIndoorAnchorsByPetId(params.petId);
  const sortedWifi = [...(params.wifiAccessPoints || [])].sort(
    (a, b) => b.signalStrength - a.signalStrength
  );

  // 2) Check Auto-learned Wi-Fi BSSID Fingerprints (stationary routers beat portable BLE)
  if (sortedWifi.length > 0 && learnedAnchors.length > 0) {
    let bestAnchor: (typeof learnedAnchors)[number] | null = null;
    let bestScore = 0;
    let bestMatchCount = 0;
    let bestAp: WifiAccessPoint | null = null;

    for (const anchor of learnedAnchors) {
      let score = 0;
      let matchCount = 0;
      let strongestMatchedAp: WifiAccessPoint | null = null;
      for (const ap of sortedWifi) {
        if (anchor.wifiBssids.includes(normalizeMac(ap.macAddress))) {
          matchCount++;
          score += Math.max(1, 100 + ap.signalStrength);
          if (!strongestMatchedAp || ap.signalStrength > strongestMatchedAp.signalStrength) {
            strongestMatchedAp = ap;
          }
        }
      }
      if (score > bestScore && strongestMatchedAp) {
        bestScore = score;
        bestMatchCount = matchCount;
        bestAnchor = anchor;
        bestAp = strongestMatchedAp;
      }
    }

    if (bestAnchor && bestAp) {
      return {
        latitude: bestAnchor.latitude,
        longitude: bestAnchor.longitude,
        accuracy: bestMatchCount >= 2 ? 12 : 20,
        locationSource: 'WIFI',
        method: 'LEARNED_WIFI_FINGERPRINT',
        label: `${bestAnchor.label} (Wi-Fi อัตโนมัติ)`,
        matchedMac: normalizeMac(bestAp.macAddress),
        rssi: bestAp.signalStrength,
      };
    }
  }

  // 3) Check Auto-learned static-MAC BLE Anchors
  for (const ble of bleCandidates) {
    const mac = normalizeMac(ble.mac);
    if (isRandomizedMac(mac)) continue;
    const matched = learnedAnchors.find((anchor) => anchor.bleMacs.includes(mac));
    if (matched) {
      const dist = estimateBleDistanceMeters(ble.rssi);
      return {
        latitude: matched.latitude,
        longitude: matched.longitude,
        accuracy: Math.max(3, Math.round(dist)),
        locationSource: 'BLE',
        method: 'LEARNED_BLE_ANCHOR',
        label: `${matched.label} (BLE อัตโนมัติ)`,
        matchedMac: mac,
        rssi: ble.rssi,
        estimatedDistanceMeters: dist,
      };
    }
  }

  // 4) External Wi-Fi Geolocation API
  if (sortedWifi.length >= 2) {
    const cacheKey = sortedWifi
      .slice(0, 3)
      .map((ap) => normalizeMac(ap.macAddress))
      .sort()
      .join('|');
    const cached = externalGeoCache.get(params.deviceId);
    if (cached && cached.key === cacheKey && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    const externalResult =
      (await resolveViaGoogleGeolocation(sortedWifi)) ||
      (await resolveViaUnwiredLabs(sortedWifi));

    if (externalResult) {
      if (externalGeoCache.size >= MAX_GEO_CACHE_ENTRIES) {
        const oldestKey = externalGeoCache.keys().next().value;
        if (oldestKey) externalGeoCache.delete(oldestKey);
      }
      externalGeoCache.set(params.deviceId, {
        key: cacheKey,
        expiresAt: Date.now() + 45_000,
        result: externalResult,
      });
      return externalResult;
    }
  }

  return null;
}
