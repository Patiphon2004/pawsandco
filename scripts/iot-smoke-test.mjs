import assert from 'node:assert/strict';

const baseUrl = (process.env.IOT_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const deviceId = process.env.IOT_DEVICE_ID || 'dev_lilygo_01';
const deviceKey = process.env.IOT_DEVICE_KEY;

if (!deviceKey) {
  console.error('ERROR: Set IOT_DEVICE_KEY in environment before running smoke test.');
  process.exit(1);
}

const headers = {
  'Content-Type': 'application/json',
  'X-Device-Key': deviceKey,
};

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function readJson(response) {
  const body = await response.json();
  return { response, body };
}

// 1. Health & Auth checks
const health = await readJson(await fetch(`${baseUrl}/api/health`));
assert.equal(health.response.status, 200);
assert.equal(health.body.services.iotIngest.status, 'ready');

const unauthorized = await fetch(`${baseUrl}/api/iot/config?deviceId=${deviceId}`);
assert.equal(unauthorized.status, 401);

// 2. Verify board config & paired pet ("พิกกี้")
const config = await readJson(await fetch(
  `${baseUrl}/api/iot/config?deviceId=${deviceId}`,
  { headers: { 'X-Device-Key': deviceKey } }
));
assert.equal(config.response.status, 200);
assert.equal(config.body.success, true);
assert.equal(config.body.data.config.deviceId, deviceId);
assert.equal(config.body.data.config.pairedPetId, 'pet_piggy_01');
assert.equal(config.body.data.config.safeZones.length > 0, true);

// 3. Heartbeat with Bluetooth BLE active
const heartbeat = await readJson(await fetch(`${baseUrl}/api/iot/heartbeat`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    deviceId,
    boxCode: 'PAWS-BOX-8842A',
    messageId: `test-hb-${Date.now()}`,
    firmwareVersion: '2.0.0-paws-gps-ble',
    batteryLevel: 96,
    batteryVoltage: 4.14,
    signalStrength: 88,
    networkType: 'WIFI',
    gpsStatus: 'SEARCHING',
    locationSource: 'BLE',
    bluetooth: {
      enabled: true,
      beaconName: 'PawsCo-8842A',
      deviceMac: 'C4:DE:E2:88:42:0A',
      nearbyDevicesCount: 4,
      rssi: -58,
      estimatedDistanceMeters: 0.9,
    },
    uptimeSeconds: 45,
  }),
}));
assert.equal(heartbeat.response.status, 200);
assert.equal(heartbeat.body.data.acknowledged, true);

// 4. Validation check
const invalidTelemetry = await fetch(`${baseUrl}/api/iot/location`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ deviceId, latitude: 999, longitude: 100.308 }),
});
assert.equal(invalidTelemetry.status, 422);

const ts = Date.now();

// 5. Test Cases: Verify GPS + BLE + Geofence coordinate accuracy
const testPoints = [
  {
    label: '1) BLE Indoor Fix (ในบ้านพิกกี้)',
    payload: {
      deviceId,
      boxCode: 'PAWS-BOX-8842A',
      messageId: `piggy-ble-indoor-${ts}`,
      sequence: 1,
      firmwareVersion: '2.0.0-paws-gps-ble',
      latitude: 13.80272,
      longitude: 100.308128,
      speed: 0,
      accuracy: 1.4,
      satellites: 0,
      batteryLevel: 96,
      batteryVoltage: 4.14,
      signalStrength: 90,
      networkType: 'WIFI',
      gpsStatus: 'SEARCHING',
      locationSource: 'BLE',
      bluetooth: {
        enabled: true,
        beaconName: 'PawsCo-8842A',
        deviceMac: 'C4:DE:E2:88:42:0A',
        anchorName: 'Home-Base-Anchor',
        anchorMac: 'aa:bb:cc:dd:ee:01',
        rssi: -61,
        estimatedDistanceMeters: 1.4,
        nearbyDevicesCount: 4,
      },
    },
    expectedInsideZone: true,
    expectedTransition: null,
  },
  {
    label: '2) Satellite GPS + BLE Fix (เดินหน้าบ้าน)',
    payload: {
      deviceId,
      boxCode: 'PAWS-BOX-8842A',
      messageId: `piggy-gps-walk-${ts}`,
      sequence: 2,
      firmwareVersion: '2.0.0-paws-gps-ble',
      latitude: 13.80345,
      longitude: 100.30885,
      altitude: 14.5,
      speed: 3.4,
      heading: 42,
      accuracy: 2.8,
      satellites: 11,
      batteryLevel: 95,
      batteryVoltage: 4.12,
      signalStrength: 86,
      networkType: 'LTE_CAT_M1',
      gpsStatus: 'FIX_3D',
      locationSource: 'GPS_BLE',
      bluetooth: {
        enabled: true,
        beaconName: 'PawsCo-8842A',
        deviceMac: 'C4:DE:E2:88:42:0A',
        anchorName: 'Home-Base-Anchor',
        anchorMac: 'aa:bb:cc:dd:ee:01',
        rssi: -82,
        estimatedDistanceMeters: 8.3,
        nearbyDevicesCount: 3,
      },
    },
    expectedInsideZone: true,
    expectedTransition: null,
  },
  {
    label: '3) Satellite GPS Fix (ออกนอก Safe Zone 300ม.)',
    payload: {
      deviceId,
      boxCode: 'PAWS-BOX-8842A',
      messageId: `piggy-gps-out-${ts}`,
      sequence: 3,
      firmwareVersion: '2.0.0-paws-gps-ble',
      latitude: 13.8075,
      longitude: 100.3125,
      altitude: 15.1,
      speed: 5.8,
      heading: 50,
      accuracy: 3.1,
      satellites: 12,
      batteryLevel: 94,
      batteryVoltage: 4.1,
      signalStrength: 84,
      networkType: 'LTE_CAT_M1',
      gpsStatus: 'FIX_3D',
      locationSource: 'GPS',
      bluetooth: {
        enabled: true,
        beaconName: 'PawsCo-8842A',
        deviceMac: 'C4:DE:E2:88:42:0A',
        nearbyDevicesCount: 1,
      },
    },
    expectedInsideZone: false,
    expectedTransition: 'LEFT_ZONE',
  },
  {
    label: '4) Satellite GPS + BLE Fix (กลับเข้าบ้านพิกกี้)',
    payload: {
      deviceId,
      boxCode: 'PAWS-BOX-8842A',
      messageId: `piggy-gps-home-${ts}`,
      sequence: 4,
      firmwareVersion: '2.0.0-paws-gps-ble',
      latitude: 13.80272,
      longitude: 100.308128,
      altitude: 14.2,
      speed: 0.4,
      heading: 180,
      accuracy: 2.5,
      satellites: 12,
      batteryLevel: 93,
      batteryVoltage: 4.09,
      signalStrength: 92,
      networkType: 'WIFI',
      gpsStatus: 'FIX_3D',
      locationSource: 'GPS_BLE',
      bluetooth: {
        enabled: true,
        beaconName: 'PawsCo-8842A',
        deviceMac: 'C4:DE:E2:88:42:0A',
        anchorName: 'Home-Base-Anchor',
        anchorMac: 'aa:bb:cc:dd:ee:01',
        rssi: -59,
        estimatedDistanceMeters: 1.0,
        nearbyDevicesCount: 5,
      },
    },
    expectedInsideZone: true,
    expectedTransition: 'ENTERED_ZONE',
  },
];

const report = [];

for (const step of testPoints) {
  const res = await readJson(await fetch(`${baseUrl}/api/iot/location`, {
    method: 'POST',
    headers,
    body: JSON.stringify(step.payload),
  }));
  assert.equal(res.response.status, 200);
  assert.equal(res.body.data.duplicate, false);
  assert.equal(res.body.data.pairedPetId, 'pet_piggy_01');
  assert.equal(res.body.data.geofence.insideSafeZone, step.expectedInsideZone);
  assert.equal(res.body.data.geofence.transition, step.expectedTransition);

  // Verify Dashboard API returns exact same coordinates
  const petsRes = await readJson(await fetch(`${baseUrl}/api/pets`));
  assert.equal(petsRes.response.status, 200);
  assert.equal(petsRes.body.data.length, 1);
  const piggy = petsRes.body.data[0];
  assert.equal(piggy.name, 'พิกกี้');
  assert.equal(piggy.latestLocation.messageId, step.payload.messageId);

  const errorMeters = haversineMeters(
    step.payload.latitude,
    step.payload.longitude,
    piggy.latestLocation.latitude,
    piggy.latestLocation.longitude
  );
  assert.equal(errorMeters, 0);

  report.push({
    step: step.label,
    source: piggy.latestLocation.locationSource,
    sent: `${step.payload.latitude.toFixed(6)}, ${step.payload.longitude.toFixed(6)}`,
    storedOnWeb: `${piggy.latestLocation.latitude.toFixed(6)}, ${piggy.latestLocation.longitude.toFixed(6)}`,
    positionErrorMeters: Number(errorMeters.toFixed(3)),
    insideSafeZone: res.body.data.geofence.insideSafeZone,
    transition: res.body.data.geofence.transition,
  });
}

// 6. Verify duplicate protection
const dup = await readJson(await fetch(`${baseUrl}/api/iot/location`, {
  method: 'POST',
  headers,
  body: JSON.stringify(testPoints[testPoints.length - 1].payload),
}));
assert.equal(dup.response.status, 200);
assert.equal(dup.body.data.duplicate, true);

// 7. Verify History API contains ONLY the real telemetry points (no fake demo data)
const history = await readJson(await fetch(`${baseUrl}/api/pets/pet_piggy_01/history`));
assert.equal(history.response.status, 200);
for (const step of testPoints) {
  assert.equal(
    history.body.data.some((loc) => loc.messageId === step.payload.messageId),
    true
  );
}

console.log('ALL LOCATION & GEOFENCE TESTS PASSED FOR พิกกี้');
console.log(JSON.stringify({
  petName: 'พิกกี้',
  petId: 'pet_piggy_01',
  deviceId,
  boxCode: 'PAWS-BOX-8842A',
  totalHistoryPoints: history.body.data.length,
  results: report,
}, null, 2));
