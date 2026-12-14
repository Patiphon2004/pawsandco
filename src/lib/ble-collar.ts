'use client';

// Paws&Co. LILYGO T-SIM7080G-S3 BLE GATT UUIDs (must match firmware)
export const PAWS_BLE_SERVICE_UUID = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
export const PAWS_BLE_CHAR_PAIR_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26a8';
export const PAWS_BLE_CHAR_LOC_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26a9';
export const PAWS_BLE_CHAR_CMD_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26aa';

export interface BleCollarInfo {
  beaconName: string;
  boxCode?: string;
  deviceId?: string;
  serialNumber?: string;
  bleMac?: string;
  firmwareVersion?: string;
  batteryLevel?: number;
  gpsHasPosition?: boolean;
  gpsLatitude?: number;
  gpsLongitude?: number;
  satellites?: number;
}

export interface BleCollarConnection {
  device: any;
  info: BleCollarInfo;
  sendCommand: (cmd: 'PING' | 'SOS_ON' | 'SOS_OFF') => Promise<boolean>;
  readLatestInfo: () => Promise<BleCollarInfo>;
  disconnect: () => void;
}

function decodeTextValue(value: DataView | undefined): string {
  if (!value) return '';
  const decoder = new TextDecoder('utf-8');
  const slice = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return decoder.decode(slice);
}

function safeParseJson(raw: string): Record<string, any> | null {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof (navigator as any).bluetooth !== 'undefined';
}

/**
 * Connect directly to the LILYGO T-SIM7080G-S3 collar over Web Bluetooth
 */
export async function connectToBleCollar(options?: {
  onDisconnect?: () => void;
}): Promise<BleCollarConnection> {
  if (!isWebBluetoothSupported()) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth กรุณาเปิดผ่าน Google Chrome หรือ Microsoft Edge');
  }

  const bluetooth = (navigator as any).bluetooth;
  const device = await bluetooth.requestDevice({
    filters: [
      { services: [PAWS_BLE_SERVICE_UUID] },
      { namePrefix: 'PawsCo' },
    ],
    optionalServices: [PAWS_BLE_SERVICE_UUID],
  });

  if (!device?.gatt) {
    throw new Error('ไม่สามารถเชื่อมต่อ GATT กับปลอกคอได้');
  }

  const onGattDisconnected = () => {
    options?.onDisconnect?.();
  };

  let server: any;
  let pairChar: any;
  let locChar: any;
  let cmdChar: any;

  try {
    server = await device.gatt.connect();
    const service = await server.getPrimaryService(PAWS_BLE_SERVICE_UUID);
    pairChar = await service.getCharacteristic(PAWS_BLE_CHAR_PAIR_UUID);
    locChar = await service.getCharacteristic(PAWS_BLE_CHAR_LOC_UUID);
    cmdChar = await service.getCharacteristic(PAWS_BLE_CHAR_CMD_UUID);
    if (typeof device.addEventListener === 'function') {
      device.addEventListener('gattserverdisconnected', onGattDisconnected);
    }
  } catch (err) {
    try {
      if (device?.gatt?.connected) device.gatt.disconnect();
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }

  const readLatestInfo = async (): Promise<BleCollarInfo> => {
    const info: BleCollarInfo = {
      beaconName: device.name || 'PawsCo-8842A',
    };

    try {
      const pairVal = await pairChar.readValue();
      const pairJson = safeParseJson(decodeTextValue(pairVal));
      if (pairJson) {
        info.boxCode = pairJson.boxCode;
        info.deviceId = pairJson.deviceId;
        info.serialNumber = pairJson.serialNumber;
        info.bleMac = pairJson.bleMac;
        info.firmwareVersion = pairJson.firmwareVersion;
        if (pairJson.beaconName) info.beaconName = pairJson.beaconName;
      }
    } catch {
      // Optional fallback if pair characteristic is unavailable
    }

    try {
      const locVal = await locChar.readValue();
      const locJson = safeParseJson(decodeTextValue(locVal));
      if (locJson) {
        if (typeof locJson.batteryLevel === 'number') info.batteryLevel = locJson.batteryLevel;
        if (typeof locJson.satellites === 'number') info.satellites = locJson.satellites;
        if (locJson.hasPosition && typeof locJson.latitude === 'number' && typeof locJson.longitude === 'number') {
          info.gpsHasPosition = true;
          info.gpsLatitude = locJson.latitude;
          info.gpsLongitude = locJson.longitude;
        }
      }
    } catch {
      // Telemetry characteristic may not have updated yet
    }

    return info;
  };

  const info = await readLatestInfo();

  const sendCommand = async (cmd: 'PING' | 'SOS_ON' | 'SOS_OFF'): Promise<boolean> => {
    try {
      const encoder = new TextEncoder();
      const bytes = encoder.encode(cmd);
      if (typeof cmdChar.writeValueWithResponse === 'function') {
        await cmdChar.writeValueWithResponse(bytes);
      } else {
        await cmdChar.writeValue(bytes);
      }
      return true;
    } catch {
      return false;
    }
  };

  const disconnect = () => {
    try {
      if (typeof device.removeEventListener === 'function') {
        device.removeEventListener('gattserverdisconnected', onGattDisconnected);
      }
      if (device?.gatt?.connected) {
        device.gatt.disconnect();
      }
    } catch {
      // Ignore disconnect errors
    }
  };

  return {
    device,
    info,
    sendCommand,
    readLatestInfo,
    disconnect,
  };
}

/**
 * Get current real-world coordinates from the user's phone/PC browser
 */
export function getCurrentBrowserPosition(): Promise<{
  latitude: number;
  longitude: number;
  accuracy: number;
}> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('เบราว์เซอร์ไม่รองรับการดึงพิกัดตำแหน่ง (Geolocation)'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 15),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('กรุณากด "อนุญาต (Allow)" การเข้าถึงตำแหน่งในเบราว์เซอร์และเปิด Location ใน Windows'));
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          reject(new Error('ไม่สามารถอ่านตำแหน่งจากอุปกรณ์ได้ กรุณาเปิด Location Service ในเครื่อง'));
        } else {
          reject(new Error('หมดเวลาค้นหาตำแหน่งจากเบราว์เซอร์ กรุณาลองอีกครั้ง'));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 10000,
      }
    );
  });
}
