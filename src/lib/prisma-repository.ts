import 'server-only';
import { randomBytes } from 'crypto';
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

export interface TelemetryPet {
  id: string;
  userId: string;
  name: string;
  primaryPhotoUrl: string;
  isLost: boolean;
  proAlerts: boolean;
  batterySaver: boolean;
  deviceId?: string;
  safeZones: SafeZone[];
  latestLocation?: LocationHistory;
}

export interface UserAuthRecord {
  user: User;
  passwordHash: string | null;
}

let seedPromise: Promise<void> | null = null;

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
}

function generateQrCodeId(petName: string): string {
  const asciiPrefix = petName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'PET';
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `QR-${asciiPrefix}-${suffix}`;
}

function safeParseDate(input: string | Date | null | undefined, fallback?: Date): Date | null {
  if (!input) return fallback ?? null;
  const d = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(d.getTime())) return fallback ?? null;
  return d;
}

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

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}

/**
 * Idempotently ensure starter demo data exists when demo mode is enabled.
 * Safe against concurrent serverless cold-start races (catches P2002 cleanly).
 */
export async function ensureDatabaseSeeded(): Promise<void> {
  const allowSeed =
    process.env.NEXT_PUBLIC_DEMO_MODE === 'true' || process.env.ALLOW_AUTO_SEED === 'true';
  if (!allowSeed) return;

  if (!seedPromise) {
    seedPromise = (async () => {
      const prisma = getPrismaClient();
      const existingUsers = await prisma.user.count();
      if (existingUsers > 0) return;

      for (const user of DEMO_USERS) {
        await prisma.user
          .upsert({
            where: { id: user.id },
            update: {},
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
          })
          .catch((err) => {
            if (!isUniqueConstraintError(err)) throw err;
          });
      }

      for (const device of DEMO_DEVICES) {
        await prisma.device
          .upsert({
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
          })
          .catch((err) => {
            if (!isUniqueConstraintError(err)) throw err;
          });
      }

      for (const pet of DEMO_PETS) {
        await prisma.pet
          .upsert({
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
                createMany: {
                  skipDuplicates: true,
                  data: pet.photos.map((photo) => ({
                    id: photo.id,
                    url: photo.url,
                    isPrimary: photo.isPrimary,
                    caption: photo.caption ?? null,
                  })),
                },
              },
              safeZones: {
                createMany: {
                  skipDuplicates: true,
                  data: DEMO_SAFE_ZONES.filter((z) => z.petId === pet.id).map((z) => ({
                    id: z.id,
                    name: z.name,
                    latitude: z.latitude,
                    longitude: z.longitude,
                    radius: z.radius,
                    isActive: z.isActive,
                  })),
                },
              },
              vaccinations: {
                createMany: {
                  skipDuplicates: true,
                  data: DEMO_VACCINATIONS.filter((v) => v.petId === pet.id).map((v) => ({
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
          })
          .catch((err) => {
            if (!isUniqueConstraintError(err)) throw err;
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

export async function dbGetUserByEmail(email: string): Promise<User | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  return row ? mapUser(row) : undefined;
}

export async function dbGetUserWithAuthByEmail(email: string): Promise<UserAuthRecord | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!row) return undefined;
  return {
    user: mapUser(row),
    passwordHash: row.passwordHash,
  };
}

export async function dbAddUser(user: User, passwordHash?: string): Promise<User> {
  await ensureDatabaseSeeded();
  const normalizedEmail = user.email.trim().toLowerCase();
  const prisma = getPrismaClient();

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new Error('EMAIL_ALREADY_EXISTS');
  }

  try {
    const created = await prisma.user.create({
      data: {
        id: user.id || generateId('usr'),
        email: normalizedEmail,
        passwordHash: passwordHash ?? null,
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
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new Error('EMAIL_ALREADY_EXISTS');
    }
    throw err;
  }
}

export async function dbUpdateUser(id: string, updates: Partial<User>): Promise<User | null> {
  await ensureDatabaseSeeded();
  const existing = await getPrismaClient().user.findUnique({ where: { id } });
  if (!existing) return null;

  const updated = await getPrismaClient().user.update({
    where: { id },
    data: {
      ...(updates.displayName !== undefined ? { displayName: updates.displayName } : {}),
      ...(updates.avatarUrl !== undefined ? { avatarUrl: updates.avatarUrl || null } : {}),
      ...(updates.phoneNumber !== undefined ? { phoneNumber: updates.phoneNumber || null } : {}),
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
    where: { qrCodeId: { equals: qrId.trim(), mode: 'insensitive' } },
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

/**
 * Slim projection for high-frequency IoT telemetry & heartbeat pings:
 * avoids fetching multi-MB base64 photos, vaccinations, and publicProfile rows.
 */
export async function dbGetPetForTelemetry(deviceId: string): Promise<TelemetryPet | undefined> {
  await ensureDatabaseSeeded();
  const row = await getPrismaClient().pet.findUnique({
    where: { deviceId },
    select: {
      id: true,
      userId: true,
      name: true,
      primaryPhotoUrl: true,
      isLost: true,
      proAlerts: true,
      batterySaver: true,
      deviceId: true,
      safeZones: { orderBy: { createdAt: 'asc' } },
      locationHistory: {
        orderBy: { timestamp: 'desc' },
        take: 1,
      },
    },
  });

  if (!row) return undefined;
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    primaryPhotoUrl: row.primaryPhotoUrl,
    isLost: row.isLost,
    proAlerts: row.proAlerts,
    batterySaver: row.batterySaver,
    deviceId: row.deviceId ?? undefined,
    safeZones: row.safeZones.map(mapSafeZone),
    latestLocation: row.locationHistory[0] ? mapLocation(row.locationHistory[0]) : undefined,
  };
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

  const created = await prisma.$transaction(async (tx) => {
    const id = generateId('pet');
    const qrCodeId = generateQrCodeId(petData.name);
    const targetDeviceId = petData.deviceId?.trim() || null;

    if (targetDeviceId) {
      const existingHolder = await tx.pet.findUnique({
        where: { deviceId: targetDeviceId },
        select: { id: true, userId: true },
      });
      if (existingHolder && existingHolder.userId !== petData.userId) {
        throw new Error('DEVICE_OWNED_BY_OTHER_USER');
      }
      if (existingHolder) {
        await tx.pet.update({
          where: { id: existingHolder.id },
          data: { deviceId: null },
        });
      }
    }

    const owner = await tx.user.findUnique({
      where: { id: petData.userId },
      select: { phoneNumber: true, email: true },
    });

    const cleanPhotos = (petData.photoUrls || []).filter(Boolean).slice(0, 5);
    const primaryUrl = petData.primaryPhotoUrl || cleanPhotos[0] || '/images/default-avatar.svg';
    const photosToCreate = cleanPhotos.length > 0 ? cleanPhotos : [primaryUrl];

    return tx.pet.create({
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
        primaryPhotoUrl: primaryUrl,
        batterySaver: petData.batterySaver,
        proAlerts: petData.proAlerts,
        deviceId: targetDeviceId,
        qrCodeId,
        isLost: false,
        photos: {
          create: photosToCreate.map((url, i) => ({
            id: generateId(`photo_${i}`),
            url,
            isPrimary: url === primaryUrl || (i === 0 && !photosToCreate.includes(primaryUrl)),
            caption: `${petData.name} - Photo ${i + 1}`,
          })),
        },
        ...(petData.initialSafeZone && petData.initialSafeZone.name.trim()
          ? {
              safeZones: {
                create: [
                  {
                    id: generateId('zone'),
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
            id: generateId('pub'),
            qrCodeId,
            displayName: petData.name,
            species: petData.species,
            breed: petData.breed,
            photoUrl: primaryUrl,
            secondaryPhotos: photosToCreate.filter((u) => u !== primaryUrl),
            contactPhone: owner?.phoneNumber || '',
            contactEmail: owner?.email || null,
            allowDirectCall: Boolean(owner?.phoneNumber),
            allowFoundReport: true,
            isLost: false,
            customMessage: `ยินดีต้อนรับสู่หน้าข้อมูลของ ${petData.name}`,
          },
        },
      },
      include: PET_INCLUDE,
    });
  });

  return mapPet(created);
}

export async function dbUpdatePet(id: string, updates: Partial<Pet>): Promise<Pet | null> {
  await ensureDatabaseSeeded();
  const prisma = getPrismaClient();

  const refreshed = await prisma.$transaction(async (tx) => {
    const existing = await tx.pet.findUnique({
      where: { id },
      include: {
        publicProfile: true,
        safeZones: { select: { id: true } },
        photos: { select: { id: true } },
        vaccinations: { select: { id: true } },
      },
    });
    if (!existing) return null;

    // Enforce 1-to-1 device binding without cross-tenant hijacking
    const nextDeviceId =
      updates.deviceId !== undefined
        ? updates.deviceId?.trim() || null
        : existing.deviceId;

    if (updates.deviceId !== undefined && nextDeviceId) {
      const existingHolder = await tx.pet.findUnique({
        where: { deviceId: nextDeviceId },
        select: { id: true, userId: true },
      });
      if (existingHolder && existingHolder.id !== id) {
        if (existingHolder.userId !== existing.userId) {
          throw new Error('DEVICE_OWNED_BY_OTHER_USER');
        }
        await tx.pet.update({
          where: { id: existingHolder.id },
          data: { deviceId: null },
        });
      }
    }

    const parsedAge = updates.age !== undefined ? Number(updates.age) : undefined;
    const parsedWeight = updates.weight !== undefined ? Number(updates.weight) : undefined;

    await tx.pet.update({
      where: { id },
      data: {
        ...(updates.name !== undefined ? { name: updates.name } : {}),
        ...(updates.species !== undefined ? { species: updates.species } : {}),
        ...(updates.breed !== undefined ? { breed: updates.breed } : {}),
        ...(parsedAge !== undefined && Number.isFinite(parsedAge) ? { age: parsedAge } : {}),
        ...(updates.gender !== undefined ? { gender: updates.gender } : {}),
        ...(parsedWeight !== undefined && Number.isFinite(parsedWeight) ? { weight: parsedWeight } : {}),
        ...(updates.coatColor !== undefined ? { coatColor: updates.coatColor ?? null } : {}),
        ...(updates.healthNotes !== undefined ? { healthNotes: updates.healthNotes ?? null } : {}),
        ...(updates.primaryPhotoUrl !== undefined ? { primaryPhotoUrl: updates.primaryPhotoUrl } : {}),
        ...(updates.batterySaver !== undefined ? { batterySaver: updates.batterySaver } : {}),
        ...(updates.proAlerts !== undefined ? { proAlerts: updates.proAlerts } : {}),
        ...(updates.isLost !== undefined ? { isLost: updates.isLost } : {}),
        ...(updates.deviceId !== undefined ? { deviceId: nextDeviceId } : {}),
      },
    });

    // Atomically persist gallery photos
    if (Array.isArray(updates.photos)) {
      const ownedPhotoIds = new Set(existing.photos.map((p) => p.id));
      const usedPhotoIds = new Set<string>();
      const cleanPhotos = updates.photos.filter((p) => p && typeof p.url === 'string' && p.url.length > 0).slice(0, 5);

      await tx.petPhoto.deleteMany({ where: { petId: id } });
      if (cleanPhotos.length > 0) {
        await tx.petPhoto.createMany({
          data: cleanPhotos.map((p, idx) => {
            const candidateId =
              p.id && ownedPhotoIds.has(p.id) && !usedPhotoIds.has(p.id)
                ? p.id
                : generateId(`photo_${idx}`);
            usedPhotoIds.add(candidateId);
            return {
              id: candidateId,
              petId: id,
              url: p.url,
              isPrimary: Boolean(p.isPrimary),
              caption: p.caption ?? null,
            };
          }),
        });
      }
    }

    // Atomically persist vaccination records
    if (Array.isArray(updates.vaccinations)) {
      const ownedVacIds = new Set(existing.vaccinations.map((v) => v.id));
      const usedVacIds = new Set<string>();
      const cleanVacs = updates.vaccinations
        .filter((v) => v && typeof v.vaccineName === 'string' && v.vaccineName.trim().length > 0)
        .slice(0, 50);

      await tx.vaccination.deleteMany({ where: { petId: id } });
      if (cleanVacs.length > 0) {
        await tx.vaccination.createMany({
          data: cleanVacs.map((v, idx) => {
            const candidateId =
              v.id && ownedVacIds.has(v.id) && !usedVacIds.has(v.id)
                ? v.id
                : generateId(`vac_${idx}`);
            usedVacIds.add(candidateId);
            return {
              id: candidateId,
              petId: id,
              vaccineName: v.vaccineName.trim(),
              administeredDate: safeParseDate(v.administeredDate, new Date())!,
              nextDueDate: safeParseDate(v.nextDueDate),
              veterinarian: v.veterinarian ?? null,
              clinicName: v.clinicName ?? null,
              batchNumber: v.batchNumber ?? null,
              notes: v.notes ?? null,
            };
          }),
        });
      }
    }

    // Atomically persist safe zones with scoped IDs (prevents cross-pet P2002 collisions)
    if (Array.isArray(updates.safeZones)) {
      const ownedZoneIds = new Set(existing.safeZones.map((z) => z.id));
      const usedZoneIds = new Set<string>();
      await tx.safeZone.deleteMany({ where: { petId: id } });
      if (updates.safeZones.length > 0) {
        await tx.safeZone.createMany({
          data: updates.safeZones.slice(0, 20).map((z, idx) => {
            const candidateId =
              z.id && ownedZoneIds.has(z.id) && !usedZoneIds.has(z.id)
                ? z.id
                : generateId(`zone_${idx}`);
            usedZoneIds.add(candidateId);
            return {
              id: candidateId,
              petId: id,
              name: z.name,
              latitude: z.latitude,
              longitude: z.longitude,
              radius: Math.min(5000, Math.max(50, Number(z.radius) || 300)),
              isActive: z.isActive ?? true,
            };
          }),
        });
      }
    }

    // Upsert publicProfile so updates are never silently dropped
    if (updates.publicProfile) {
      const pp = updates.publicProfile;
      const isLostVal = typeof updates.isLost === 'boolean' ? updates.isLost : pp.isLost;
      await tx.publicPetProfile.upsert({
        where: { petId: id },
        update: {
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
          isLost: isLostVal,
        },
        create: {
          id: generateId('pub'),
          petId: id,
          qrCodeId: existing.qrCodeId,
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
          isLost: isLostVal,
        },
      });
    } else if (typeof updates.isLost === 'boolean' && existing.publicProfile) {
      await tx.publicPetProfile.update({
        where: { petId: id },
        data: { isLost: updates.isLost },
      });
    }

    if (typeof updates.batterySaver === 'boolean' && nextDeviceId) {
      await tx.device
        .update({
          where: { id: nextDeviceId },
          data: {
            powerSaveMode: updates.batterySaver,
            updateIntervalSeconds: updates.batterySaver ? 300 : 10,
          },
        })
        .catch(() => null);
    }

    return tx.pet.findUnique({ where: { id }, include: PET_INCLUDE });
  });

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
export async function dbGetLocationsByPetId(
  petId: string,
  options: { limit?: number; from?: string; to?: string } = {}
): Promise<LocationHistory[]> {
  await ensureDatabaseSeeded();
  const limit = Math.min(Math.max(options.limit ?? 1000, 1), 2000);
  const fromDate = safeParseDate(options.from);
  const toDate = safeParseDate(options.to);

  const timestampFilter: Prisma.DateTimeFilter = {};
  if (fromDate) timestampFilter.gte = fromDate;
  if (toDate) timestampFilter.lte = toDate;

  const rows = await getPrismaClient().locationHistory.findMany({
    where: {
      petId,
      ...(fromDate || toDate ? { timestamp: timestampFilter } : {}),
    },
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
      id: generateId('loc'),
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
      timestamp: safeParseDate(location.timestamp, new Date())!,
      receivedAt: safeParseDate(location.receivedAt, new Date())!,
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
  try {
    const updated = await getPrismaClient().device.update({
      where: { id },
      data: {
        ...(updates.boxCode !== undefined ? { boxCode: updates.boxCode } : {}),
        ...(updates.firmwareVersion !== undefined ? { firmwareVersion: updates.firmwareVersion } : {}),
        ...(updates.batteryLevel !== undefined ? { batteryLevel: updates.batteryLevel } : {}),
        ...(updates.batteryVoltage !== undefined ? { batteryVoltage: updates.batteryVoltage } : {}),
        ...(updates.signalStrength !== undefined ? { signalStrength: updates.signalStrength } : {}),
        ...(updates.isOnline !== undefined ? { isOnline: updates.isOnline } : {}),
        ...(updates.lastSeenAt !== undefined ? { lastSeenAt: safeParseDate(updates.lastSeenAt, new Date())! } : {}),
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
  } catch {
    return null;
  }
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
      timestamp: safeParseDate(alert.timestamp, new Date())!,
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
