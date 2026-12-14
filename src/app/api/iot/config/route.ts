import { dataStore } from '@/lib/data-store';
import {
  formatZodIssues,
  getDeviceConfig,
  IOT_PROTOCOL_VERSION,
  iotJson,
  verifyDeviceRequest,
} from '@/lib/iot-api';
import { requireAuth } from '@/lib/server-auth';
import { iotConfigUpdateSchema } from '@/schemas/iot.schema';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const deviceId = searchParams.get('deviceId')?.trim() || '';

  if (!deviceId) {
    return iotJson({ success: false, error: 'DEVICE_ID_REQUIRED' }, 400);
  }

  const auth = verifyDeviceRequest(request, deviceId);
  if (!auth.ok) return auth.response;

  const config = await getDeviceConfig(deviceId);
  if (!config) {
    return iotJson({ success: false, error: 'DEVICE_NOT_FOUND' }, 404);
  }

  return iotJson({
    success: true,
    data: {
      protocolVersion: IOT_PROTOCOL_VERSION,
      serverTime: new Date().toISOString(),
      config,
    },
  });
}

/**
 * Updating device tracking interval / power-save mode requires an authenticated owner or ADMIN
 * so a compromised collar cannot silence its own reporting interval.
 */
export async function PUT(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return iotJson({ success: false, error: 'INVALID_JSON' }, 400);
  }

  const parsed = iotConfigUpdateSchema.safeParse(body);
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

  const [device, pet] = await Promise.all([
    dataStore.getDeviceById(parsed.data.deviceId),
    dataStore.getPetForTelemetry(parsed.data.deviceId),
  ]);

  if (!device) {
    return iotJson({ success: false, error: 'DEVICE_NOT_FOUND' }, 404);
  }

  const isAdmin = auth.session.role === 'ADMIN';
  const isOwner = Boolean(pet && pet.userId === auth.session.userId);
  if (!isAdmin && !isOwner) {
    return iotJson({ success: false, error: 'FORBIDDEN' }, 403);
  }

  if (pet && parsed.data.powerSaveMode !== undefined) {
    await dataStore.updatePet(pet.id, { batterySaver: parsed.data.powerSaveMode });
  }

  const updatedDevice = await dataStore.updateDevice(parsed.data.deviceId, {
    updateIntervalSeconds: parsed.data.updateIntervalSeconds ?? device.updateIntervalSeconds,
    powerSaveMode: parsed.data.powerSaveMode ?? device.powerSaveMode,
  });

  return iotJson({
    success: true,
    data: {
      serverTime: new Date().toISOString(),
      config: await getDeviceConfig(parsed.data.deviceId, {
        device: updatedDevice || device,
        pet,
      }),
    },
  });
}
