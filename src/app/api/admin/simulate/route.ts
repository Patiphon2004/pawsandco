import { z } from 'zod';
import { getConfiguredDeviceKey } from '@/lib/iot-api';
import { privateJson, requireAdmin } from '@/lib/server-auth';
import { POST as postIotLocation } from '@/app/api/iot/location/route';
import { POST as postIotHeartbeat } from '@/app/api/iot/heartbeat/route';

export const dynamic = 'force-dynamic';

const simulateSchema = z.object({
  mode: z.enum(['location', 'heartbeat']),
  deviceId: z.string().trim().min(3).max(64),
  payload: z.record(z.unknown()),
});

/**
 * Server-side admin proxy for the IoT test bench so device keys are never shipped to browsers.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return privateJson({ success: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' }, 400);
    }

    const parsed = simulateSchema.safeParse(body);
    if (!parsed.success) {
      return privateJson({ success: false, error: 'ข้อมูลคำขอจำลองไม่ถูกต้อง' }, 422);
    }

    const { mode, deviceId, payload } = parsed.data;
    const serverKey = getConfiguredDeviceKey(deviceId);
    if (!serverKey) {
      return privateJson(
        {
          success: false,
          error: `ยังไม่ได้ตั้งค่าคีย์สำหรับอุปกรณ์ ${deviceId} ใน IOT_DEVICE_KEYS`,
        },
        400
      );
    }

    const targetPath = mode === 'location' ? '/api/iot/location' : '/api/iot/heartbeat';
    const syntheticRequest = new Request(`http://internal.local${targetPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Key': serverKey,
      },
      body: JSON.stringify({ ...payload, deviceId }),
    });

    const upstream =
      mode === 'location'
        ? await postIotLocation(syntheticRequest)
        : await postIotHeartbeat(syntheticRequest);
    const data = await upstream.json();

    return privateJson(data, upstream.status);
  } catch (error) {
    console.error('[POST /api/admin/simulate]', error);
    return privateJson({ success: false, error: 'ไม่สามารถจำลองการส่ง Telemetry ได้' }, 500);
  }
}
