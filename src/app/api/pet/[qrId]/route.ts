import { NextResponse } from 'next/server';
import { dataStore } from '@/lib/data-store';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: { qrId: string } }
) {
  try {
    const pet = await dataStore.getPetByQrId(params.qrId);
    if (!pet || !pet.publicProfile) {
      return NextResponse.json(
        { success: false, error: 'Pet profile not found' },
        { status: 404 }
      );
    }

    const pp = pet.publicProfile;

    // Return sanitized public profile: strictly strip internal petId and live GPS coordinates,
    // and respect allowDirectCall privacy preference.
    return NextResponse.json(
      {
        success: true,
        data: {
          id: pp.id,
          qrCodeId: pp.qrCodeId,
          displayName: pp.displayName,
          species: pp.species,
          breed: pp.breed,
          photoUrl: pp.photoUrl,
          secondaryPhotos: pp.secondaryPhotos ?? [],
          contactPhone: pp.allowDirectCall ? pp.contactPhone : '',
          contactEmail: pp.allowDirectCall ? pp.contactEmail : undefined,
          allowDirectCall: pp.allowDirectCall,
          allowFoundReport: pp.allowFoundReport,
          specialNeeds: pp.specialNeeds,
          rewardNote: pp.rewardNote,
          customMessage: pp.customMessage,
          isLost: Boolean(pet.isLost),
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/pet/[qrId]]', error);
    return NextResponse.json(
      { success: false, error: 'Unable to load pet profile' },
      { status: 500 }
    );
  }
}
