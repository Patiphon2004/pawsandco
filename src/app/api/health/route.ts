import { NextResponse } from 'next/server';
import { IOT_PROTOCOL_VERSION } from '@/lib/iot-api';
import { dataStore } from '@/lib/data-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
  const deviceKeysConfigured = Boolean(process.env.IOT_DEVICE_KEYS?.trim());
  const mqttConfigured = Boolean(process.env.MQTT_BROKER_URL?.trim());
  const storage = await dataStore.getStorageHealth();

  return NextResponse.json({
    status: deviceKeysConfigured && storage.persistent ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    version: '2.0.0',
    environment: process.env.NODE_ENV || 'development',
    mode: dataStore.isPostgres() ? 'cloud_postgres' : (demoMode ? 'demo' : 'production'),
    services: {
      webApi: { status: 'online' },
      storage,
      iotIngest: {
        status: deviceKeysConfigured ? 'ready' : 'configuration_required',
        protocolVersion: IOT_PROTOCOL_VERSION,
      },
      mqttBroker: {
        status: mqttConfigured ? 'configured' : 'disabled',
      },
    },
  }, {
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}
