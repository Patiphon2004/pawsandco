import 'server-only';
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '@/lib/prisma';
import { DEMO_USERS } from '@/data/demo-users';
import { DEMO_DEVICES } from '@/data/demo-devices';
import { DEMO_PETS } from '@/data/demo-pets';
import { DEMO_SAFE_ZONES } from '@/data/demo-zones';
import { DEMO_VACCINATIONS } from '@/data/demo-vaccinations';
import type {
  Alert,
  AlertSeverity,
  AlertType,
  BluetoothTelemetry,
  Device,
  FoundPetReport,
  Gender,
  GpsStatus,
  IndoorAnchorFingerprint,
  Language,
  LocationEventType,
  LocationHistory,
  LocationSource,
  NetworkType,
  Pet,
  PetPhoto,
  PetSpecies,
  PublicPetProfile,
  Role,
  SafeZone,
  User,
  Vaccination,
} from '@/types';

let seedPromise: Promise<void> | null = null;

function computeDeviceOnline(lastSeenAt: Date | string | null | undefined, updateIntervalSeconds?: number): boolean {
  if (!lastSeenAt) return false;
  const seenMs = typeof lastSeenAt === 'string' ? new Date(lastSeenAt).getTime() : lastSeenAt.getTime();
  if (!Number.isFinite(seenMs)) return false;
  const maxSilentMs = Math.max(180_000, (updateIntervalSeconds || 60) * 3000);
  return Date.now() - seenMs <= maxSilentMs;
}

function toJsonInput(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.DbNull;
  return value as Prisma.InputJsonValue;
}

function mapUser(row: {
  id: string;
  email: string;
  displayName: string;
  role: string;
  avatarUrl: string | null;
  phoneNumber: string | null;
  preferredLanguage: string;
  emailNotifications: boolean;
  smsNotifications: boolean;
  createdAt: Date;
  updatedAt: Date;
}): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role as Role,
    avatarUrl: row.avatarUrl ?? undefined,
    phoneNumber: row.phoneNumber ?? undefined,
    preferredLanguage: (row.preferredLanguage === 'en' ? 'en' : 'th') as Language,
    emailNotifications: row.emailNotifications,
    smsNotifications: row.smsNotifications,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapDevice(row: {
  id: string;
  boxCode: string | null;
  serialNumber: string;
  model: string;
  imei: string | null;
  macAddress: string;
  firmwareVersion: string;
  batteryLevel: number;
  batteryVoltage: number | null;
  signalStrength: number;
  isOnline: boolean;
  lastSeenAt: Date;
  networkType: string;
  gpsStatus: string;
  updateIntervalSeconds: number;
  powerSaveMode: boolean;
  locationSource: string | null;
  bluetooth: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}): Device {
  return {
    id: row.id,
    boxCode: row.boxCode ?? undefined,
    serialNumber: row.serialNumber,
    model: row.model,
    imei: row.imei ?? undefined,
    macAddress: row.macAddress,
    firmwareVersion: row.firmwareVersion,
    batteryLevel: row.batteryLevel,
    batteryVoltage: row.batteryVoltage ?? undefined,
    signalStrength: row.signalStrength,
    isOnline: computeDeviceOnline(row.lastSeenAt, row.updateIntervalSeconds),
    lastSeenAt: row.lastSeenAt.toISOString(),
    networkType: row.networkType as NetworkType,
    gpsStatus: row.gpsStatus as GpsStatus,
    updateIntervalSeconds: row.updateIntervalSeconds,
    powerSaveMode: row.powerSaveMode,
    locationSource: (row.locationSource as LocationSource | null) ?? undefined,
    bluetooth: (row.bluetooth as BluetoothTelemetry | null) ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapLocation(row: {
  id: string;
  petId: string;
  deviceId: string | null;
  messageId: string | null;
  sequence: number | null;
  latitude: number;
  longitude: number;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  accuracy: number | null;
  satellites: number | null;
  hdop: number | null;
  batteryLevel: number;
  batteryVoltage: number | null;
  signalStrength: number | null;
  eventType: string;
  locationSource: string | null;
  bluetooth: Prisma.JsonValue | null;
  note: string | null;
  timestamp: Date;
  receivedAt: Date | null;
}): LocationHistory {
  return {
    id: row.id,
    petId: row.petId,
    deviceId: row.deviceId ?? undefined,
    messageId: row.messageId ?? undefined,
    sequence: row.sequence ?? undefined,
    latitude: row.latitude,
    longitude: row.longitude,
    altitude: row.altitude ?? undefined,
    speed: row.speed ?? undefined,
    heading: row.heading ?? undefined,
    accuracy: row.accuracy ?? undefined,
    satellites: row.satellites ?? undefined,
    hdop: row.hdop ?? undefined,
    batteryLevel: row.batteryLevel,
    batteryVoltage: row.batteryVoltage ?? undefined,
    signalStrength: row.signalStrength ?? undefined,
    eventType: row.eventType as LocationEventType,
    locationSource: (row.locationSource as LocationSource | null) ?? undefined,
    bluetooth: (row.bluetooth as BluetoothTelemetry | null) ?? undefined,
    note: row.note ?? undefined,
    timestamp: row.timestamp.toISOString(),
    receivedAt: row.receivedAt?.toISOString(),
  };
}

function mapSafeZone(row: {
  id: string;
  petId: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): SafeZone {
  return {
    id: row.id,
    petId: row.petId,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    radius: row.radius,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapVaccination(row: {
  id: string;
  petId: string;
  vaccineName: string;
  administeredDate: Date;
  nextDueDate: Date | null;
  veterinarian: string | null;
  clinicName: string | null;
  batchNumber: string | null;
  notes: string | null;
}): Vaccination {
  return {
    id: row.id,
    petId: row.petId,
    vaccineName: row.vaccineName,
    administeredDate: row.administeredDate.toISOString(),
    nextDueDate: row.nextDueDate?.toISOString(),
    veterinarian: row.veterinarian ?? undefined,
    clinicName: row.clinicName ?? undefined,
    batchNumber: row.batchNumber ?? undefined,
    notes: row.notes ?? undefined,
  };
}

function mapPhoto(row: {
  id: string;
  petId: string;
  url: string;
  isPrimary: boolean;
  caption: string | null;
  createdAt: Date;
}): PetPhoto {
  return {
    id: row.id,
    petId: row.petId,
    url: row.url,
    isPrimary: row.isPrimary,
    caption: row.caption ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapPublicProfile(row: {
  id: string;
  petId: string;
  qrCodeId: string;
  displayName: string;
  species: string;
  breed: string;
  photoUrl: string;
  secondaryPhotos: string[];
  contactPhone: string;
  contactEmail: string | null;
  allowDirectCall: boolean;
  allowFoundReport: boolean;
  specialNeeds: string | null;
  rewardNote: string | null;
  customMessage: string | null;
  isLost: boolean;
}): PublicPetProfile {
  return {
    id: row.id,
    petId: row.petId,
    qrCodeId: row.qrCodeId,
    displayName: row.displayName,
    species: row.species as PetSpecies,
    breed: row.breed,
    photoUrl: row.photoUrl,
    secondaryPhotos: row.secondaryPhotos,
    contactPhone: row.contactPhone,
    contactEmail: row.contactEmail ?? undefined,
    allowDirectCall: row.allowDirectCall,
    allowFoundReport: row.allowFoundReport,
    specialNeeds: row.specialNeeds ?? undefined,
    rewardNote: row.rewardNote ?? undefined,
    customMessage: row.customMessage ?? undefined,
    isLost: row.isLost,
  };
}

function mapAlert(row: {
  id: string;
  userId: string;
  petId: string;
  petName: string;
  petAvatarUrl: string | null;
  type: string;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  latitude: number | null;
  longitude: number | null;
  timestamp: Date;
}): Alert {
  return {
    id: row.id,
    userId: row.userId,
    petId: row.petId,
    petName: row.petName,
    petAvatarUrl: row.petAvatarUrl ?? undefined,
    type: row.type as AlertType,
    title: row.title,
    message: row.message,
    severity: row.severity as AlertSeverity,
    isRead: row.isRead,
    timestamp: row.timestamp.toISOString(),
    location:
      row.latitude !== null && row.longitude !== null
        ? { latitude: row.latitude, longitude: row.longitude }
        : undefined,
  };
}

const PET_INCLUDE = {
  device: true,
  photos: { orderBy: { createdAt: 'asc' as const } },
  safeZones: { orderBy: { createdAt: 'asc' as const } },
  vaccinations: { orderBy: { administeredDate: 'desc' as const } },
  publicProfile: true,
  locationHistory: {
    orderBy: { timestamp: 'desc' as const },
    take: 1,
  },
};

type PetWithRelations = Prisma.PetGetPayload<{ include: typeof PET_INCLUDE }>;

function mapPet(row: PetWithRelations): Pet {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    species: row.species as PetSpecies,
    breed: row.breed,
    age: row.age,
    gender: row.gender as Gender,
    weight: row.weight,
    coatColor: row.coatColor ?? undefined,
    healthNotes: row.healthNotes ?? undefined,
    primaryPhotoUrl: row.primaryPhotoUrl,
    photos: row.photos.map(mapPhoto),
    batterySaver: row.batterySaver,
    proAlerts: row.proAlerts,
    deviceId: row.deviceId ?? undefined,
    device: row.device ? mapDevice(row.device) : undefined,
    qrCodeId: row.qrCodeId,
    safeZones: row.safeZones.map(mapSafeZone),
    vaccinations: row.vaccinations.map(mapVaccination),
    latestLocation: row.locationHistory[0] ? mapLocation(row.locationHistory[0]) : undefined,
    publicProfile: row.publicProfile ? mapPublicProfile(row.publicProfile) : undefined,
    isLost: row.isLost,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Idempotently ensure the starter user, LILYGO device, and default pet exist in PostgreSQL.
 * Runs at most once per serverless cold start.
 */
export async function ensureDatabaseSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const prisma = getPrismaClient();
      const existingUsers = await prisma.user.count();
      if (existingUsers > 0) return;

      for (const user of DEMO_USERS) {
        await prisma.user.upsert({
          where: { id: user.id },
          update: {},
          create: {
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            role: user.role,
            avatarUrl: user.avatarUrl ?? null,
            phoneNumber: user.phoneNumber ?? null,
            preferredLanguage: user.preferredLanguage,
            emailNotifications: user.emailNotifications,
            smsNotifications: user.smsNotifications,
          },
        });
      }

      for (const device of DEMO_DEVICES) {
        await prisma.device.upsert({
          where: { id: device.id },
          update: {},
          create: {
            id: device.id,
            boxCode: device.boxCode ?? null,
            serialNumber: device.serialNumber,
            model: device.model,
            imei: device.imei ?? null,
            macAddress: device.macAddress,
            firmwareVersion: device.firmwareVersion,
            batteryLevel: device.batteryLevel,
            batteryVoltage: device.batteryVoltage ?? null,
            signalStrength: device.signalStrength,
            isOnline: false,
            lastSeenAt: new Date(device.lastSeenAt),
            networkType: device.networkType,
            gpsStatus: device.gpsStatus,
            updateIntervalSeconds: device.updateIntervalSeconds,
            powerSaveMode: device.powerSaveMode,
            locationSource: device.locationSource ?? null,
            bluetooth: toJsonInput(device.bluetooth),
          },
        });
      }

      for (const pet of DEMO_PETS) {
        await prisma.pet.upsert({
          where: { id: pet.id },
          update: {},
          create: {
            id: pet.id,
            userId: pet.userId,
            name: pet.name,
            species: pet.species,
            breed: pet.breed,
            age: pet.age,
            gender: pet.gender,
            weight: pet.weight,
            coatColor: pet.coatColor ?? null,
            healthNotes: pet.healthNotes ?? null,
            primaryPhotoUrl: pet.primaryPhotoUrl,
            batterySaver: pet.batterySaver,
            proAlerts: pet.proAlerts,
            deviceId: pet.deviceId ?? null,
            qrCodeId: pet.qrCodeId,
            isLost: pet.isLost,
            photos: {
              create: pet.photos.map((photo) => ({
                id: photo.id,
                url: photo.url,
                isPrimary: photo.isPrimary,
                caption: photo.caption ?? null,
              })),
            },
            safeZones: {
              create: DEMO_SAFE_ZONES.filter((z) => z.petId === pet.id).map((z) => ({
                id: z.id,
                name: z.name,
                latitude: z.latitude,
                longitude: z.longitude,
                radius: z.radius,
                isActive: z.isActive,
              })),
            },
            vaccinations: {
              create: DEMO_VACCINATIONS.filter((v) => v.petId === pet.id).map((v) => ({
                id: v.id,
                vaccineName: v.vaccineName,
                administeredDate: new Date(v.administeredDate),
                nextDueDate: v.nextDueDate ? new Date(v.nextDueDate) : null,
                veterinarian: v.veterinarian ?? null,
                clinicName: v.clinicName ?? null,
                batchNumber: v.batchNumber ?? null,
                notes: v.notes ?? null,
              })),
            },
            ...(pet.publicProfile
              ? {
                  publicProfile: {
                    create: {
                      id: pet.publicProfile.id,
                      qrCodeId: pet.publicProfile.qrCodeId,
                      displayName: pet.publicProfile.displayName,
                      species: pet.publicProfile.species,
                      breed: pet.publicProfile.breed,
                      photoUrl: pet.publicProfile.photoUrl,
                      secondaryPhotos: pet.publicProfile.secondaryPhotos ?? [],
                      contactPhone: pet.publicProfile.contactPhone,
                      contactEmail: pet.publicProfile.contactEmail ?? null,
                      allowDirectCall: pet.publicProfile.allowDirectCall,
                      allowFoundReport: pet.publicProfile.allowFoundReport,
                      specialNeeds: pet.publicProfile.specialNeeds ?? null,
                      rewardNote: pet.publicProfile.rewardNote ?? null,
                      customMessage: pet.publicProfile.customMessage ?? null,
                      isLost: pet.publicProfile.isLost,
                    },
                  },
                }
              : {}),
          },
        });
      }
    })().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }

  await seedPromise;
}

// --- Health Check ---
export async function dbPing(): Promise<boolean> {
  try {
    const prisma = getPrismaClient();
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

// --- Users ---
export async function dbGetUsers(): Promise<User[]> {
  await ensureDatabaseSeeded();
  const rows = await getPrismaClient().user.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map(mapUser);
}

export async function dbGetUserById(id: string): Promise<User | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().user.findUnique({ where: { id } });
  return row ? mapUser(row) : undefined;
}

export async function dbAddUser(user: User): Promise<User> {
  await ensureDatabaseSeeded();
  const created = await getPrismaClient().user.upsert({
    where: { email: user.email.toLowerCase() },
    update: {
      displayName: user.displayName,
      phoneNumber: user.phoneNumber ?? null,
    },
    create: {
      id: user.id,
      email: user.email.toLowerCase(),
      displayName: user.displayName,
      role: user.role,
      avatarUrl: user.avatarUrl ?? null,
      phoneNumber: user.phoneNumber ?? null,
      preferredLanguage: user.preferredLanguage,
      emailNotifications: user.emailNotifications,
      smsNotifications: user.smsNotifications,
    },
  });
  return mapUser(created);
}

export async function dbUpdateUser(id: string, updates: Partial<User>): Promise<User | null> {
  await ensureDatabaseSeeded();
  const existing = await getPrismaClient().user.findUnique({ where: { id } });
  if (!existing) return null;

  const updated = await getPrismaClient().user.update({
    where: { id },
    data: {
      ...(updates.displayName !== undefined ? { displayName: updates.displayName } : {}),
      ...(updates.email !== undefined ? { email: updates.email } : {}),
      ...(updates.avatarUrl !== undefined ? { avatarUrl: updates.avatarUrl } : {}),
      ...(updates.phoneNumber !== undefined ? { phoneNumber: updates.phoneNumber } : {}),
      ...(updates.preferredLanguage !== undefined ? { preferredLanguage: updates.preferredLanguage } : {}),
      ...(updates.emailNotifications !== undefined ? { emailNotifications: updates.emailNotifications } : {}),
      ...(updates.smsNotifications !== undefined ? { smsNotifications: updates.smsNotifications } : {}),
    },
  });
  return mapUser(updated);
}

// --- Pets ---
export async function dbGetPets(userId?: string): Promise<Pet[]> {
  await ensureDatabaseSeeded();
  const rows = await getPrismaClient().pet.findMany({
    where: userId ? { userId } : undefined,
    include: PET_INCLUDE,
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(mapPet);
}

export async function dbGetPetById(id: string): Promise<Pet | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().pet.findUnique({
    where: { id },
    include: PET_INCLUDE,
  });
  return row ? mapPet(row) : undefined;
}

export async function dbGetPetByQrId(qrId: string): Promise<Pet | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().pet.findFirst({
    where: { qrCodeId: { equals: qrId, mode: 'insensitive' } },
    include: PET_INCLUDE,
  });
  return row ? mapPet(row) : undefined;
}

export async function dbGetPetByDeviceId(deviceId: string): Promise<Pet | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().pet.findUnique({
    where: { deviceId },
    include: PET_INCLUDE,
  });
  return row ? mapPet(row) : undefined;
}

export async function dbCreatePet(
  petData: Omit<Pet, 'id' | 'createdAt' | 'updatedAt' | 'qrCodeId' | 'photos' | 'safeZones' | 'vaccinations'> & {
    photoUrls: string[];
    initialSafeZone?: {
      name: string;
      radius: number;
      latitude?: number;
      longitude?: number;
    };
  }
): Promise<Pet> {
  await ensureDatabaseSeeded();
  const prisma = getPrismaClient();
  const id = `pet_${Date.now()}`;
  const qrCodeId = `QR-${petData.name.toUpperCase().slice(0, 4)}-${Math.floor(1000 + Math.random() * 9000)}`;

  if (petData.deviceId) {
    await prisma.pet.updateMany({
      where: { deviceId: petData.deviceId },
      data: { deviceId: null },
    });
  }

  const created = await prisma.pet.create({
    data: {
      id,
      userId: petData.userId,
      name: petData.name,
      species: petData.species,
      breed: petData.breed,
      age: petData.age,
      gender: petData.gender,
      weight: petData.weight,
      coatColor: petData.coatColor ?? null,
      healthNotes: petData.healthNotes ?? null,
      primaryPhotoUrl: petData.primaryPhotoUrl,
      batterySaver: petData.batterySaver,
      proAlerts: petData.proAlerts,
      deviceId: petData.deviceId ?? null,
      qrCodeId,
      isLost: false,
      photos: {
        create: petData.photoUrls.map((url, i) => ({
          id: `photo_${id}_${i}`,
          url,
          isPrimary: i === 0 || url === petData.primaryPhotoUrl,
          caption: `${petData.name} - Photo ${i + 1}`,
        })),
      },
      ...(petData.initialSafeZone && petData.initialSafeZone.name.trim()
        ? {
            safeZones: {
              create: [
                {
                  id: `zone_${id}_${Date.now()}`,
                  name: petData.initialSafeZone.name.trim(),
                  latitude: petData.initialSafeZone.latitude ?? 13.7314,
                  longitude: petData.initialSafeZone.longitude ?? 100.559,
                  radius: Math.min(5000, Math.max(50, Number(petData.initialSafeZone.radius) || 300)),
                  isActive: true,
                },
              ],
            },
          }
        : {}),
      publicProfile: {
        create: {
          id: `pub_${id}`,
          qrCodeId,
          displayName: petData.name,
          species: petData.species,
          breed: petData.breed,
          photoUrl: petData.primaryPhotoUrl,
          secondaryPhotos: petData.photoUrls.slice(1),
          contactPhone: '081-234-5678',
          contactEmail: 'demo@pawsandco.com',
          allowDirectCall: true,
          allowFoundReport: true,
          isLost: false,
          customMessage: `ยินดีต้อนรับสู่หน้าข้อมูลของ ${petData.name}`,
        },
      },
    },
    include: PET_INCLUDE,
  });

  return mapPet(created);
}

export async function dbUpdatePet(id: string, updates: Partial<Pet>): Promise<Pet | null> {
  await ensureDatabaseSeeded();
  const prisma = getPrismaClient();
  const existing = await prisma.pet.findUnique({ where: { id }, include: { publicProfile: true } });
  if (!existing) return null;

  // Enforce 1-to-1 device binding if deviceId changes
  if (typeof updates.deviceId === 'string' && updates.deviceId.trim()) {
    const targetDeviceId = updates.deviceId.trim();
    await prisma.pet.updateMany({
      where: { deviceId: targetDeviceId, id: { not: id } },
      data: { deviceId: null },
    });
  }

  await prisma.pet.update({
    where: { id },
    data: {
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.species !== undefined ? { species: updates.species } : {}),
      ...(updates.breed !== undefined ? { breed: updates.breed } : {}),
      ...(updates.age !== undefined ? { age: Number(updates.age) } : {}),
      ...(updates.gender !== undefined ? { gender: updates.gender } : {}),
      ...(updates.weight !== undefined ? { weight: Number(updates.weight) } : {}),
      ...(updates.coatColor !== undefined ? { coatColor: updates.coatColor } : {}),
      ...(updates.healthNotes !== undefined ? { healthNotes: updates.healthNotes } : {}),
      ...(updates.primaryPhotoUrl !== undefined ? { primaryPhotoUrl: updates.primaryPhotoUrl } : {}),
      ...(updates.batterySaver !== undefined ? { batterySaver: updates.batterySaver } : {}),
      ...(updates.proAlerts !== undefined ? { proAlerts: updates.proAlerts } : {}),
      ...(updates.isLost !== undefined ? { isLost: updates.isLost } : {}),
      ...(updates.deviceId !== undefined ? { deviceId: updates.deviceId?.trim() || null } : {}),
    },
  });

  if (Array.isArray(updates.safeZones)) {
    await prisma.safeZone.deleteMany({ where: { petId: id } });
    if (updates.safeZones.length > 0) {
      await prisma.safeZone.createMany({
        data: updates.safeZones.map((z) => ({
          id: z.id || `zone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          petId: id,
          name: z.name,
          latitude: z.latitude,
          longitude: z.longitude,
          radius: Math.min(5000, Math.max(50, Number(z.radius) || 300)),
          isActive: z.isActive ?? true,
        })),
      });
    }
  }

  if (updates.publicProfile && existing.publicProfile) {
    const pp = updates.publicProfile;
    await prisma.publicPetProfile.update({
      where: { petId: id },
      data: {
        displayName: pp.displayName,
        species: pp.species,
        breed: pp.breed,
        photoUrl: pp.photoUrl,
        secondaryPhotos: pp.secondaryPhotos ?? [],
        contactPhone: pp.contactPhone,
        contactEmail: pp.contactEmail ?? null,
        allowDirectCall: pp.allowDirectCall,
        allowFoundReport: pp.allowFoundReport,
        specialNeeds: pp.specialNeeds ?? null,
        rewardNote: pp.rewardNote ?? null,
        customMessage: pp.customMessage ?? null,
        isLost: typeof updates.isLost === 'boolean' ? updates.isLost : pp.isLost,
      },
    });
  } else if (typeof updates.isLost === 'boolean' && existing.publicProfile) {
    await prisma.publicPetProfile.update({
      where: { petId: id },
      data: { isLost: updates.isLost },
    });
  }

  const targetDeviceId = updates.deviceId?.trim() || existing.deviceId;
  if (typeof updates.batterySaver === 'boolean' && targetDeviceId) {
    await prisma.device
      .update({
        where: { id: targetDeviceId },
        data: {
          powerSaveMode: updates.batterySaver,
          updateIntervalSeconds: updates.batterySaver ? 300 : 10,
        },
      })
      .catch(() => null);
  }

  const refreshed = await prisma.pet.findUnique({ where: { id }, include: PET_INCLUDE });
  return refreshed ? mapPet(refreshed) : null;
}

export async function dbDeletePet(id: string): Promise<boolean> {
  await ensureDatabaseSeeded();
  try {
    await getPrismaClient().pet.delete({ where: { id } });
    return true;
  } catch {
    return false;
  }
}

// --- Safe Zones ---
export async function dbGetSafeZonesByPetId(petId: string): Promise<SafeZone[]> {
  await ensureDatabaseSeeded();
  const rows = await getPrismaClient().safeZone.findMany({
    where: { petId },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(mapSafeZone);
}

// --- Locations ---
export async function dbGetLocationsByPetId(petId: string, limit = 1000): Promise<LocationHistory[]> {
  await ensureDatabaseSeeded();
  const rows = await getPrismaClient().locationHistory.findMany({
    where: { petId },
    orderBy: { timestamp: 'desc' },
    take: limit,
  });
  return rows.reverse().map(mapLocation);
}

export async function dbGetLocationByMessageId(
  deviceId: string,
  messageId: string
): Promise<LocationHistory | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().locationHistory.findFirst({
    where: { deviceId, messageId },
  });
  return row ? mapLocation(row) : undefined;
}

export async function dbRecordLocation(location: Omit<LocationHistory, 'id'>): Promise<LocationHistory> {
  await ensureDatabaseSeeded();
  const created = await getPrismaClient().locationHistory.create({
    data: {
      id: `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      petId: location.petId,
      deviceId: location.deviceId ?? null,
      messageId: location.messageId ?? null,
      sequence: location.sequence ?? null,
      latitude: location.latitude,
      longitude: location.longitude,
      altitude: location.altitude ?? null,
      speed: location.speed ?? null,
      heading: location.heading ?? null,
      accuracy: location.accuracy ?? null,
      satellites: location.satellites ?? null,
      hdop: location.hdop ?? null,
      batteryLevel: location.batteryLevel,
      batteryVoltage: location.batteryVoltage ?? null,
      signalStrength: location.signalStrength ?? null,
      eventType: location.eventType,
      locationSource: location.locationSource ?? null,
      bluetooth: toJsonInput(location.bluetooth),
      note: location.note ?? null,
      timestamp: new Date(location.timestamp),
      receivedAt: location.receivedAt ? new Date(location.receivedAt) : new Date(),
    },
  });
  return mapLocation(created);
}

// --- Devices ---
export async function dbGetDevices(): Promise<Device[]> {
  await ensureDatabaseSeeded();
  const rows = await getPrismaClient().device.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map(mapDevice);
}

export async function dbGetDeviceById(id: string): Promise<Device | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().device.findUnique({ where: { id } });
  return row ? mapDevice(row) : undefined;
}

export async function dbUpdateDevice(id: string, updates: Partial<Device>): Promise<Device | null> {
  await ensureDatabaseSeeded();
  const existing = await getPrismaClient().device.findUnique({ where: { id } });
  if (!existing) return null;

  const updated = await getPrismaClient().device.update({
    where: { id },
    data: {
      ...(updates.boxCode !== undefined ? { boxCode: updates.boxCode } : {}),
      ...(updates.firmwareVersion !== undefined ? { firmwareVersion: updates.firmwareVersion } : {}),
      ...(updates.batteryLevel !== undefined ? { batteryLevel: updates.batteryLevel } : {}),
      ...(updates.batteryVoltage !== undefined ? { batteryVoltage: updates.batteryVoltage } : {}),
      ...(updates.signalStrength !== undefined ? { signalStrength: updates.signalStrength } : {}),
      ...(updates.isOnline !== undefined ? { isOnline: updates.isOnline } : {}),
      ...(updates.lastSeenAt !== undefined ? { lastSeenAt: new Date(updates.lastSeenAt) } : {}),
      ...(updates.networkType !== undefined ? { networkType: updates.networkType } : {}),
      ...(updates.gpsStatus !== undefined ? { gpsStatus: updates.gpsStatus } : {}),
      ...(updates.updateIntervalSeconds !== undefined
        ? { updateIntervalSeconds: updates.updateIntervalSeconds }
        : {}),
      ...(updates.powerSaveMode !== undefined ? { powerSaveMode: updates.powerSaveMode } : {}),
      ...(updates.locationSource !== undefined ? { locationSource: updates.locationSource } : {}),
      ...(updates.bluetooth !== undefined ? { bluetooth: toJsonInput(updates.bluetooth) } : {}),
    },
  });
  return mapDevice(updated);
}

// --- Indoor Anchors ---
export async function dbGetIndoorAnchorsByPetId(petId: string): Promise<IndoorAnchorFingerprint[]> {
  await ensureDatabaseSeeded();
  const rows = await getPrismaClient().indoorAnchor.findMany({
    where: { petId },
    orderBy: { updatedAt: 'desc' },
  });
  return rows.map((row) => ({
    id: row.id,
    petId: row.petId,
    label: row.label,
    latitude: row.latitude,
    longitude: row.longitude,
    bleMacs: row.bleMacs,
    wifiBssids: row.wifiBssids,
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function dbUpsertIndoorAnchor(
  anchor: Omit<IndoorAnchorFingerprint, 'id' | 'updatedAt'>
): Promise<IndoorAnchorFingerprint> {
  await ensureDatabaseSeeded();
  const prisma = getPrismaClient();
  const existing = await prisma.indoorAnchor.findUnique({
    where: { petId_label: { petId: anchor.petId, label: anchor.label } },
  });

  const mergedBle = Array.from(new Set([...(existing?.bleMacs || []), ...anchor.bleMacs])).slice(-24);
  const mergedWifi = Array.from(new Set([...(existing?.wifiBssids || []), ...anchor.wifiBssids])).slice(-24);

  const saved = await prisma.indoorAnchor.upsert({
    where: { petId_label: { petId: anchor.petId, label: anchor.label } },
    update: {
      latitude: anchor.latitude,
      longitude: anchor.longitude,
      bleMacs: mergedBle,
      wifiBssids: mergedWifi,
    },
    create: {
      petId: anchor.petId,
      label: anchor.label,
      latitude: anchor.latitude,
      longitude: anchor.longitude,
      bleMacs: mergedBle,
      wifiBssids: mergedWifi,
    },
  });

  return {
    id: saved.id,
    petId: saved.petId,
    label: saved.label,
    latitude: saved.latitude,
    longitude: saved.longitude,
    bleMacs: saved.bleMacs,
    wifiBssids: saved.wifiBssids,
    updatedAt: saved.updatedAt.toISOString(),
  };
}

// --- Alerts ---
export async function dbGetAlerts(userId?: string): Promise<Alert[]> {
  await ensureDatabaseSeeded();
  const rows = await getPrismaClient().alert.findMany({
    where: userId ? { userId } : undefined,
    orderBy: { timestamp: 'desc' },
    take: 50,
  });
  return rows.map(mapAlert);
}

export async function dbAddAlert(
  alert: Omit<Alert, 'id' | 'timestamp' | 'isRead'> & { timestamp?: string },
  dedupeWindowMs = 5 * 60 * 1000
): Promise<Alert | null> {
  await ensureDatabaseSeeded();
  const prisma = getPrismaClient();
  const since = new Date(Date.now() - dedupeWindowMs);
  const recent = await prisma.alert.findFirst({
    where: {
      petId: alert.petId,
      type: alert.type,
      timestamp: { gte: since },
    },
  });
  if (recent) return null;

  const created = await prisma.alert.create({
    data: {
      userId: alert.userId,
      petId: alert.petId,
      petName: alert.petName,
      petAvatarUrl: alert.petAvatarUrl ?? null,
      type: alert.type,
      title: alert.title,
      message: alert.message,
      severity: alert.severity,
      isRead: false,
      latitude: alert.location?.latitude ?? null,
      longitude: alert.location?.longitude ?? null,
      timestamp: alert.timestamp ? new Date(alert.timestamp) : new Date(),
    },
  });
  return mapAlert(created);
}

export async function dbMarkAllAlertsAsRead(userId?: string): Promise<number> {
  await ensureDatabaseSeeded();
  const result = await getPrismaClient().alert.updateMany({
    where: {
      ...(userId ? { userId } : {}),
      isRead: false,
    },
    data: { isRead: true },
  });
  return result.count;
}

// --- Found Pet Reports ---
export async function dbCreateFoundReport(
  report: Omit<FoundPetReport, 'id' | 'reportedAt' | 'status'>
): Promise<FoundPetReport> {
  await ensureDatabaseSeeded();
  const created = await getPrismaClient().foundPetReport.create({
    data: {
      petId: report.petId,
      qrCodeId: report.qrCodeId,
      reporterName: report.reporterName,
      reporterPhone: report.reporterPhone,
      reporterEmail: report.reporterEmail ?? null,
      locationDescription: report.locationDescription,
      message: report.message ?? null,
      photoUrl: report.photoUrl ?? null,
      status: 'PENDING',
    },
  });
  return {
    id: created.id,
    petId: created.petId,
    qrCodeId: created.qrCodeId,
    reporterName: created.reporterName,
    reporterPhone: created.reporterPhone,
    reporterEmail: created.reporterEmail ?? undefined,
    locationDescription: created.locationDescription,
    message: created.message ?? undefined,
    photoUrl: created.photoUrl ?? undefined,
    reportedAt: created.reportedAt.toISOString(),
    status: created.status as FoundPetReport['status'],
  };
}
