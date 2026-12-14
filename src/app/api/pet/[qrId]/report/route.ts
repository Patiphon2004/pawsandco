import { NextResponse } from 'next/server';
import { dataStore } from '@/lib/data-store';
import { foundPetReportSchema } from '@/schemas/user.schema';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: { qrId: string } }
) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'ข้อมูล JSON ไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const parsed = foundPetReportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน',
        },
        { status: 422 }
      );
    }

    const pet = await dataStore.getPetByQrId(params.qrId);
    if (!pet || !pet.publicProfile) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบข้อมูลสัตว์เลี้ยงสำหรับรหัส QR นี้' },
        { status: 404 }
      );
    }

    if (!pet.publicProfile.allowFoundReport) {
      return NextResponse.json(
        { success: false, error: 'เจ้าของปิดรับการแจ้งเบาะแสสำหรับโปรไฟล์นี้' },
        { status: 403 }
      );
    }

    const { reporterName, reporterPhone, reporterEmail, locationDescription, message, photoUrl, latitude, longitude } =
      parsed.data;

    const report = await dataStore.createFoundReport({
      petId: pet.id,
      qrCodeId: pet.qrCodeId,
      reporterName,
      reporterPhone,
      reporterEmail: reporterEmail || undefined,
      locationDescription,
      latitude,
      longitude,
      message,
      photoUrl: photoUrl || undefined,
    });

    // Notify the pet owner immediately via a high-priority Alert
    await dataStore.addAlert(
      {
        userId: pet.userId,
        petId: pet.id,
        petName: pet.name,
        petAvatarUrl: pet.primaryPhotoUrl,
        type: 'SOS',
        title: `มีผู้พบเห็น ${pet.name}! (แจ้งจากป้าย QR)`,
        message: `${reporterName} (${reporterPhone}) แจ้งว่าพบที่: ${locationDescription}${message ? ` — "${message}"` : ''}`,
        severity: 'CRITICAL',
        location:
          typeof latitude === 'number' && typeof longitude === 'number'
            ? { latitude, longitude }
            : undefined,
      },
      60 * 1000
    );

    return NextResponse.json(
      {
        success: true,
        data: {
          id: report.id,
          qrCodeId: report.qrCodeId,
          reportedAt: report.reportedAt,
          status: report.status,
        },
        message: 'Report submitted successfully to pet owner',
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[POST /api/pet/[qrId]/report]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถส่งรายงานได้ในขณะนี้' },
      { status: 500 }
    );
  }
}
