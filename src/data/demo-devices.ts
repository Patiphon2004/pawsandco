import { Device } from '@/types';

export const DEMO_DEVICES: Device[] = [
  {
    id: 'dev_lilygo_01',
    boxCode: 'PAWS-BOX-8842A',
    serialNumber: 'LILYGO-S3-7080-8842A',
    model: 'LILYGO T-SIM7080G-S3 ESP32-S3 (16MB Flash / 8MB PSRAM)',
    imei: '864293041234567',
    macAddress: 'C4:DE:E2:88:42:0A',
    firmwareVersion: '2.0.0-paws-gps-ble',
    batteryLevel: 100,
    batteryVoltage: 4.18,
    signalStrength: 0,
    isOnline: false,
    lastSeenAt: '2026-11-26T09:00:00.000Z',
    networkType: 'OFFLINE',
    gpsStatus: 'SEARCHING',
    updateIntervalSeconds: 10,
    powerSaveMode: false,
    locationSource: 'GPS_BLE',
    createdAt: '2026-11-26T09:00:00.000Z',
    updatedAt: '2026-11-26T09:00:00.000Z',
  },
];

/**
 * Resolve a scanned QR code or manually entered collar code to a registered Device.
 * Supports:
 *  - Box code:        PAWS-BOX-8842A
 *  - Device ID:       dev_lilygo_01
 *  - Serial number:   LILYGO-S3-7080-8842A or 7080-8842
 *  - Structured URI:  paws://pair?deviceId=dev_lilygo_01&box=PAWS-BOX-8842A
 *  - JSON payload:    {"deviceId":"dev_lilygo_01","boxCode":"PAWS-BOX-8842A"}
 */
export function resolveDeviceFromQrCode(rawCode: string, devices: Device[] = DEMO_DEVICES): Device | null {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;

  const candidates = new Set<string>([trimmed]);

  // Support JSON QR payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const key of ['deviceId', 'boxCode', 'serialNumber', 'code']) {
        if (typeof parsed[key] === 'string' && parsed[key].trim()) {
          candidates.add(parsed[key].trim());
        }
      }
    } catch {
      // Fall through to string matching
    }
  }

  // Support URL / URI query params (e.g. https://.../pair?deviceId=... or paws://pair?code=...)
  if (trimmed.includes('://') || trimmed.includes('?')) {
    try {
      const parsedUrl = new URL(trimmed.includes('://') ? trimmed : `https://paws.local/${trimmed}`);
      for (const key of ['deviceId', 'box', 'boxCode', 'code', 'serial']) {
        const val = parsedUrl.searchParams.get(key);
        if (val?.trim()) candidates.add(val.trim());
      }
    } catch {
      // Ignore invalid URL
    }
  }

  // Support colon-separated token e.g. PAWS:dev_lilygo_01:PAWS-BOX-8842A
  if (trimmed.includes(':')) {
    trimmed.split(':').forEach((part) => {
      if (part.trim()) candidates.add(part.trim());
    });
  }

  for (const candidate of Array.from(candidates)) {
    const normalized = candidate.toUpperCase();
    const matched = devices.find((dev) => {
      const idUpper = dev.id.toUpperCase();
      const serialUpper = dev.serialNumber.toUpperCase();
      const boxUpper = (dev.boxCode || '').toUpperCase();
      return (
        idUpper === normalized
        || serialUpper === normalized
        || (boxUpper && boxUpper === normalized)
        || serialUpper.includes(normalized)
        || (boxUpper && boxUpper.includes(normalized))
      );
    });
    if (matched) return matched;
  }

  return null;
}
