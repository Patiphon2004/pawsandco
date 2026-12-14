import 'server-only';
import { randomBytes } from 'crypto';
import {
  Pet,
  User,
  Device,
  SafeZone,
  LocationHistory,
  Alert,
  Vaccination,
  FoundPetReport,
  IndoorAnchorFingerprint,
} from '@/types';
import type { TelemetryPet, UserAuthRecord } from '@/lib/prisma-repository';
import { DEMO_PETS } from '@/data/demo-pets';
import { DEMO_USERS } from '@/data/demo-users';
import { DEMO_DEVICES } from '@/data/demo-devices';
import { DEMO_SAFE_ZONES } from '@/data/demo-zones';
import { DEMO_ALL_LOCATIONS } from '@/data/demo-locations';
import { DEMO_ALERTS } from '@/data/demo-alerts';
import { DEMO_VACCINATIONS } from '@/data/demo-vaccinations';
import {
  loadPersistedAppState,
  loadPersistedTelemetry,
  persistAppState,
  persistTelemetry,
} from '@/lib/telemetry-repository';

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
}

function generateQrCodeId(petName: string): string {
  const asciiPrefix =
    petName
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 4) || 'PET';
  return `QR-${asciiPrefix}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

class DemoStore {
  private pets: Pet[] = [];
  private users: User[] = [];
  private userPasswords: Record<string, string> = {};
  private devices: Device[] = [];
  private safeZones: SafeZone[] = [];
  private locations: LocationHistory[] = [];
  private alerts: Alert[] = [];
  private vaccinations: Vaccination[] = [];
  private foundReports: FoundPetReport[] = [];
  private indoorAnchors: IndoorAnchorFingerprint[] = [];

  constructor() {
    this.reset(true);
  }

  private computeDeviceOnline(device: Device): boolean {
    if (!device.lastSeenAt) return false;
    const seenMs = new Date(device.lastSeenAt).getTime();
    if (!Number.isFinite(seenMs)) return false;
    const maxSilentMs = Math.max(180_000, (device.updateIntervalSeconds || 60) * 3000);
    return Date.now() - seenMs <= maxSilentMs;
  }

  private refreshOnlineStatus() {
    for (const device of this.devices) {
      device.isOnline = this.computeDeviceOnline(device);
    }
    for (const pet of this.pets) {
      if (pet.deviceId) {
        const linked = this.devices.find((d) => d.id === pet.deviceId);
        if (linked) {
          pet.device = linked;
        }
      } else if (pet.device) {
        pet.device.isOnline = this.computeDeviceOnline(pet.device);
      }
    }
  }

  private saveState() {
    persistAppState({
      pets: this.pets,
      users: this.users,
      userPasswords: this.userPasswords,
      devices: this.devices,
      safeZones: this.safeZones,
      vaccinations: this.vaccinations,
      foundReports: this.foundReports,
      indoorAnchors: this.indoorAnchors,
      alerts: this.alerts,
    });
  }

  public reset(hydrateFromDisk = false) {
    const saved = hydrateFromDisk ? loadPersistedAppState() : null;
    if (saved) {
      this.pets = saved.pets;
      this.users = saved.users;
      this.userPasswords = saved.userPasswords && typeof saved.userPasswords === 'object' ? saved.userPasswords : {};
      this.devices =
        Array.isArray(saved.devices) && saved.devices.length > 0
          ? saved.devices
          : JSON.parse(JSON.stringify(DEMO_DEVICES));
      this.safeZones = Array.isArray(saved.safeZones)
        ? saved.safeZones
        : this.pets.flatMap((p) => p.safeZones || []);
      this.vaccinations = Array.isArray(saved.vaccinations)
        ? saved.vaccinations
        : JSON.parse(JSON.stringify(DEMO_VACCINATIONS));
      this.foundReports = Array.isArray(saved.foundReports) ? saved.foundReports : [];
      this.indoorAnchors = Array.isArray(saved.indoorAnchors) ? saved.indoorAnchors : [];
    } else {
      this.pets = JSON.parse(JSON.stringify(DEMO_PETS));
      this.users = JSON.parse(JSON.stringify(DEMO_USERS));
      this.userPasswords = {};
      this.devices = JSON.parse(JSON.stringify(DEMO_DEVICES));
      this.safeZones = JSON.parse(JSON.stringify(DEMO_SAFE_ZONES));
      this.vaccinations = JSON.parse(JSON.stringify(DEMO_VACCINATIONS));
      this.foundReports = [];
      this.indoorAnchors = [];
    }

    const demoLocations: LocationHistory[] = JSON.parse(JSON.stringify(DEMO_ALL_LOCATIONS));
    const persistedLocations = loadPersistedTelemetry();
    const knownIds = new Set(demoLocations.map((location) => location.id));
    this.locations = [
      ...demoLocations,
      ...persistedLocations.filter((location) => !knownIds.has(location.id)),
    ];
    this.alerts = Array.isArray(saved?.alerts)
      ? saved.alerts
      : JSON.parse(JSON.stringify(DEMO_ALERTS));

    for (const pet of this.pets) {
      const latest = this.locations
        .filter((location) => location.petId === pet.id)
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0];

      if (!latest || !latest.deviceId) continue;
      pet.latestLocation = latest;

      const device = this.devices.find((candidate) => candidate.id === latest.deviceId);
      if (device) {
        device.batteryLevel = latest.batteryLevel;
        device.batteryVoltage = latest.batteryVoltage ?? device.batteryVoltage;
        device.signalStrength = latest.signalStrength ?? device.signalStrength;
        device.lastSeenAt = latest.receivedAt || latest.timestamp;
        device.isOnline = this.computeDeviceOnline(device);
        pet.device = device;
      }
    }
    this.refreshOnlineStatus();
  }

  // --- Users ---
  public getUsers(): User[] {
    return [...this.users];
  }

  public addUser(user: User, passwordHash?: string): User {
    const normalizedEmail = user.email.trim().toLowerCase();
    if (this.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      throw new Error('EMAIL_ALREADY_EXISTS');
    }
    const created: User = {
      ...user,
      id: user.id || generateId('usr'),
      email: normalizedEmail,
    };
    this.users.push(created);
    if (passwordHash) {
      this.userPasswords[created.id] = passwordHash;
    }
    this.saveState();
    return created;
  }

  public getUserById(id: string): User | undefined {
    return this.users.find((u) => u.id === id);
  }

  public getUserByEmail(email: string): User | undefined {
    const normalized = email.trim().toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === normalized);
  }

  public getUserWithAuthByEmail(email: string): UserAuthRecord | undefined {
    const user = this.getUserByEmail(email);
    if (!user) return undefined;
    return {
      user,
      passwordHash: this.userPasswords[user.id] ?? null,
    };
  }

  public updateUser(id: string, updates: Partial<User>): User | null {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx === -1) return null;
    const { id: _id, role: _role, email: _email, ...safeUpdates } = updates;
    this.users[idx] = {
      ...this.users[idx],
      ...safeUpdates,
      updatedAt: new Date().toISOString(),
    };
    this.saveState();
    return this.users[idx];
  }

  // --- Pets ---
  public getPets(userId?: string): Pet[] {
    this.refreshOnlineStatus();
    if (userId) {
      return this.pets.filter((p) => p.userId === userId);
    }
    return [...this.pets];
  }

  public getPetById(id: string): Pet | undefined {
    this.refreshOnlineStatus();
    return this.pets.find((p) => p.id === id);
  }

  public getPetByQrId(qrId: string): Pet | undefined {
    const normalized = qrId.trim().toLowerCase();
    return this.pets.find((p) => p.qrCodeId.toLowerCase() === normalized);
  }

  public getPetByDeviceId(deviceId: string): Pet | undefined {
    this.refreshOnlineStatus();
    return this.pets.find((pet) => pet.deviceId === deviceId);
  }

  public getPetForTelemetry(deviceId: string): TelemetryPet | undefined {
    const pet = this.getPetByDeviceId(deviceId);
    if (!pet) return undefined;
    return {
      id: pet.id,
      userId: pet.userId,
      name: pet.name,
      primaryPhotoUrl: pet.primaryPhotoUrl,
      isLost: pet.isLost,
      proAlerts: pet.proAlerts,
      batterySaver: pet.batterySaver,
      deviceId: pet.deviceId,
      safeZones: pet.safeZones,
      latestLocation: pet.latestLocation,
    };
  }

  public createPet(
    petData: Omit<Pet, 'id' | 'createdAt' | 'updatedAt' | 'qrCodeId' | 'photos' | 'safeZones' | 'vaccinations'> & {
      photoUrls: string[];
      initialSafeZone?: {
        name: string;
        radius: number;
        latitude?: number;
        longitude?: number;
      };
    }
  ): Pet {
    const targetDeviceId = petData.deviceId?.trim() || undefined;
    if (targetDeviceId) {
      const existingHolder = this.pets.find((p) => p.deviceId === targetDeviceId);
      if (existingHolder && existingHolder.userId !== petData.userId) {
        throw new Error('DEVICE_OWNED_BY_OTHER_USER');
      }
      if (existingHolder) {
        existingHolder.deviceId = undefined;
        existingHolder.device = undefined;
      }
    }

    const id = generateId('pet');
    const qrCodeId = generateQrCodeId(petData.name);
    const now = new Date().toISOString();
    const owner = this.getUserById(petData.userId);

    const cleanPhotoUrls = (petData.photoUrls || []).filter(Boolean).slice(0, 5);
    const primaryPhotoUrl = petData.primaryPhotoUrl || cleanPhotoUrls[0] || '/images/default-avatar.svg';
    const photosToCreate = cleanPhotoUrls.length > 0 ? cleanPhotoUrls : [primaryPhotoUrl];

    const photos = photosToCreate.map((url, i) => ({
      id: generateId(`photo_${i}`),
      petId: id,
      url,
      isPrimary: url === primaryPhotoUrl || (i === 0 && !photosToCreate.includes(primaryPhotoUrl)),
      caption: `${petData.name} - Photo ${i + 1}`,
      createdAt: now,
    }));

    const initialZones: SafeZone[] = [];
    if (petData.initialSafeZone && petData.initialSafeZone.name.trim()) {
      const zone: SafeZone = {
        id: generateId('zone'),
        petId: id,
        name: petData.initialSafeZone.name.trim(),
        latitude: petData.initialSafeZone.latitude ?? 13.7314,
        longitude: petData.initialSafeZone.longitude ?? 100.559,
        radius: Math.min(5000, Math.max(50, Number(petData.initialSafeZone.radius) || 300)),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      initialZones.push(zone);
      this.safeZones.push(zone);
    }

    const { initialSafeZone: _ignoredZone, photoUrls: _ignoredPhotos, ...basePetData } = petData;

    const newPet: Pet = {
      ...basePetData,
      deviceId: targetDeviceId,
      primaryPhotoUrl,
      id,
      qrCodeId,
      photos,
      safeZones: initialZones,
      vaccinations: [],
      isLost: false,
      publicProfile: {
        id: generateId('pub'),
        petId: id,
        qrCodeId,
        displayName: petData.name,
        species: petData.species,
        breed: petData.breed,
        photoUrl: primaryPhotoUrl,
        secondaryPhotos: photosToCreate.filter((u) => u !== primaryPhotoUrl),
        contactPhone: owner?.phoneNumber || '',
        contactEmail: owner?.email || undefined,
        allowDirectCall: Boolean(owner?.phoneNumber),
        allowFoundReport: true,
        isLost: false,
        customMessage: `ยินดีต้อนรับสู่หน้าข้อมูลของ ${petData.name}`,
      },
      createdAt: now,
      updatedAt: now,
    };

    if (targetDeviceId) {
      const dev = this.devices.find((d) => d.id === targetDeviceId);
      if (dev) newPet.device = dev;
    }

    this.pets.push(newPet);
    this.saveState();
    return newPet;
  }

  public updatePet(id: string, updates: Partial<Pet>): Pet | null {
    const idx = this.pets.findIndex((p) => p.id === id);
    if (idx === -1) return null;

    const existingPet = this.pets[idx];

    // Enforce 1-to-1 device binding without cross-tenant hijacking
    if (typeof updates.deviceId === 'string' && updates.deviceId.trim()) {
      const targetDeviceId = updates.deviceId.trim();
      const existingHolder = this.pets.find((p) => p.id !== id && p.deviceId === targetDeviceId);
      if (existingHolder && existingHolder.userId !== existingPet.userId) {
        throw new Error('DEVICE_OWNED_BY_OTHER_USER');
      }
      if (existingHolder) {
        existingHolder.deviceId = undefined;
        existingHolder.device = undefined;
        existingHolder.updatedAt = new Date().toISOString();
      }
    }

    const { id: _id, userId: _userId, qrCodeId: _qrCodeId, ...safeUpdates } = updates;
    const nextDeviceId =
      safeUpdates.deviceId !== undefined
        ? safeUpdates.deviceId?.trim() || undefined
        : existingPet.deviceId;

    this.pets[idx] = {
      ...existingPet,
      ...safeUpdates,
      deviceId: nextDeviceId,
      device:
        safeUpdates.deviceId !== undefined
          ? nextDeviceId
            ? this.getDeviceById(nextDeviceId)
            : undefined
          : safeUpdates.device ?? existingPet.device,
      updatedAt: new Date().toISOString(),
    };

    if (Array.isArray(safeUpdates.safeZones)) {
      const cleanZones = safeUpdates.safeZones.slice(0, 20).map((z) => ({
        ...z,
        id: z.id || generateId('zone'),
        petId: id,
        radius: Math.min(5000, Math.max(50, Number(z.radius) || 300)),
      }));
      this.pets[idx].safeZones = cleanZones;
      this.safeZones = [...this.safeZones.filter((z) => z.petId !== id), ...cleanZones];
    }

    if (Array.isArray(safeUpdates.vaccinations)) {
      const cleanVacs = safeUpdates.vaccinations.slice(0, 50).map((v) => ({
        ...v,
        id: v.id || generateId('vac'),
        petId: id,
      }));
      this.pets[idx].vaccinations = cleanVacs;
      this.vaccinations = [...this.vaccinations.filter((v) => v.petId !== id), ...cleanVacs];
    }

    if (typeof safeUpdates.isLost === 'boolean' && this.pets[idx].publicProfile) {
      this.pets[idx].publicProfile = {
        ...this.pets[idx].publicProfile,
        isLost: safeUpdates.isLost,
      };
    }

    if (typeof safeUpdates.batterySaver === 'boolean' && nextDeviceId) {
      const updatedDevice = this.updateDevice(nextDeviceId, {
        powerSaveMode: safeUpdates.batterySaver,
        updateIntervalSeconds: safeUpdates.batterySaver ? 300 : 10,
      });
      if (updatedDevice) this.pets[idx].device = updatedDevice;
    }

    this.saveState();
    return this.pets[idx];
  }

  public deletePet(id: string): boolean {
    const initialLen = this.pets.length;
    this.pets = this.pets.filter((p) => p.id !== id);
    if (this.pets.length < initialLen) {
      this.safeZones = this.safeZones.filter((z) => z.petId !== id);
      this.locations = this.locations.filter((l) => l.petId !== id);
      this.alerts = this.alerts.filter((a) => a.petId !== id);
      this.vaccinations = this.vaccinations.filter((v) => v.petId !== id);
      this.indoorAnchors = this.indoorAnchors.filter((a) => a.petId !== id);
      this.saveState();
      return true;
    }
    return false;
  }

  // --- Safe Zones ---
  public getSafeZonesByPetId(petId: string): SafeZone[] {
    return this.safeZones.filter((z) => z.petId === petId);
  }

  public addSafeZone(zone: Omit<SafeZone, 'id' | 'createdAt' | 'updatedAt'>): SafeZone {
    const now = new Date().toISOString();
    const newZone: SafeZone = {
      ...zone,
      id: generateId('zone'),
      createdAt: now,
      updatedAt: now,
    };
    this.safeZones.push(newZone);

    const pet = this.getPetById(zone.petId);
    if (pet) {
      pet.safeZones.push(newZone);
    }

    this.saveState();
    return newZone;
  }

  public deleteSafeZone(id: string): boolean {
    this.safeZones = this.safeZones.filter((z) => z.id !== id);
    this.pets.forEach((p) => {
      p.safeZones = p.safeZones.filter((z) => z.id !== id);
    });
    this.saveState();
    return true;
  }

  // --- Vaccinations ---
  public getVaccinationsByPetId(petId: string): Vaccination[] {
    return this.vaccinations.filter((v) => v.petId === petId);
  }

  public addVaccination(vac: Omit<Vaccination, 'id'>): Vaccination {
    const newVac: Vaccination = {
      ...vac,
      id: generateId('vac'),
    };
    this.vaccinations.push(newVac);

    const pet = this.getPetById(vac.petId);
    if (pet) {
      pet.vaccinations.push(newVac);
    }

    this.saveState();
    return newVac;
  }

  // --- Location Telemetry ---
  public getLocationsByPetId(
    petId: string,
    options: { limit?: number; from?: string; to?: string } = {}
  ): LocationHistory[] {
    const fromMs = options.from ? new Date(options.from).getTime() : NaN;
    const toMs = options.to ? new Date(options.to).getTime() : NaN;
    const limit = Math.min(Math.max(options.limit ?? 1000, 1), 2000);

    const filtered = this.locations
      .filter((location) => {
        if (location.petId !== petId) return false;
        const ts = new Date(location.timestamp).getTime();
        if (Number.isFinite(fromMs) && ts < fromMs) return false;
        if (Number.isFinite(toMs) && ts > toMs) return false;
        return true;
      })
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return filtered.length > limit ? filtered.slice(-limit) : filtered;
  }

  public getLocationByMessageId(deviceId: string, messageId: string): LocationHistory | undefined {
    return this.locations.find(
      (location) => location.deviceId === deviceId && location.messageId === messageId
    );
  }

  public recordLocation(location: Omit<LocationHistory, 'id'>): LocationHistory {
    const newLoc: LocationHistory = {
      ...location,
      id: generateId('loc'),
    };
    this.locations.push(newLoc);
    if (newLoc.deviceId) persistTelemetry(newLoc);

    const pet = this.getPetById(location.petId);
    if (pet) {
      pet.latestLocation = newLoc;
    }

    return newLoc;
  }

  // --- Devices ---
  public getDevices(): Device[] {
    this.refreshOnlineStatus();
    return [...this.devices];
  }

  public getDeviceById(id: string): Device | undefined {
    this.refreshOnlineStatus();
    return this.devices.find((d) => d.id === id);
  }

  public updateDevice(id: string, updates: Partial<Device>): Device | null {
    const idx = this.devices.findIndex((d) => d.id === id);
    if (idx === -1) return null;
    this.devices[idx] = {
      ...this.devices[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    this.saveState();
    return this.devices[idx];
  }

  // --- Indoor Anchors ---
  public getIndoorAnchorsByPetId(petId: string): IndoorAnchorFingerprint[] {
    return this.indoorAnchors.filter((anchor) => anchor.petId === petId);
  }

  public upsertIndoorAnchor(anchor: Omit<IndoorAnchorFingerprint, 'id' | 'updatedAt'>): IndoorAnchorFingerprint {
    const now = new Date().toISOString();
    const existingIdx = this.indoorAnchors.findIndex(
      (item) => item.petId === anchor.petId && item.label.toLowerCase() === anchor.label.toLowerCase()
    );

    if (existingIdx >= 0) {
      const existing = this.indoorAnchors[existingIdx];
      const mergedBle = Array.from(new Set([...existing.bleMacs, ...anchor.bleMacs])).slice(-24);
      const mergedWifi = Array.from(new Set([...existing.wifiBssids, ...anchor.wifiBssids])).slice(-24);
      this.indoorAnchors[existingIdx] = {
        ...existing,
        latitude: anchor.latitude,
        longitude: anchor.longitude,
        bleMacs: mergedBle,
        wifiBssids: mergedWifi,
        updatedAt: now,
      };
      this.saveState();
      return this.indoorAnchors[existingIdx];
    }

    const created: IndoorAnchorFingerprint = {
      id: generateId('anchor'),
      ...anchor,
      bleMacs: Array.from(new Set(anchor.bleMacs)).slice(-24),
      wifiBssids: Array.from(new Set(anchor.wifiBssids)).slice(-24),
      updatedAt: now,
    };
    this.indoorAnchors.push(created);

    // Cap at 30 anchors per pet (not globally across tenants)
    const petAnchors = this.indoorAnchors.filter((a) => a.petId === anchor.petId);
    if (petAnchors.length > 30) {
      const keepIds = new Set(petAnchors.slice(-30).map((a) => a.id));
      this.indoorAnchors = this.indoorAnchors.filter(
        (a) => a.petId !== anchor.petId || keepIds.has(a.id)
      );
    }

    this.saveState();
    return created;
  }

  // --- Alerts ---
  public getAlerts(userId?: string): Alert[] {
    if (userId) {
      return this.alerts.filter((a) => a.userId === userId);
    }
    return [...this.alerts];
  }

  public addAlert(
    alert: Omit<Alert, 'id' | 'timestamp' | 'isRead'> & { timestamp?: string },
    dedupeWindowMs = 5 * 60 * 1000
  ): Alert | null {
    const now = Date.now();
    const recentDuplicate = this.alerts.find(
      (existing) =>
        existing.petId === alert.petId &&
        existing.type === alert.type &&
        now - new Date(existing.timestamp).getTime() < dedupeWindowMs
    );
    if (recentDuplicate) return null;

    const created: Alert = {
      ...alert,
      id: generateId('alt'),
      isRead: false,
      timestamp: alert.timestamp || new Date(now).toISOString(),
    };
    this.alerts.unshift(created);

    // Cap at 50 alerts per user (not globally across tenants)
    const userAlerts = this.alerts.filter((a) => a.userId === alert.userId);
    if (userAlerts.length > 50) {
      const keepIds = new Set(userAlerts.slice(0, 50).map((a) => a.id));
      this.alerts = this.alerts.filter((a) => a.userId !== alert.userId || keepIds.has(a.id));
    }

    this.saveState();
    return created;
  }

  public markAlertAsRead(id: string): boolean {
    const alert = this.alerts.find((a) => a.id === id);
    if (alert) {
      alert.isRead = true;
      this.saveState();
      return true;
    }
    return false;
  }

  public markAllAlertsAsRead(userId?: string): number {
    let count = 0;
    for (const alert of this.alerts) {
      if ((!userId || alert.userId === userId) && !alert.isRead) {
        alert.isRead = true;
        count++;
      }
    }
    if (count > 0) this.saveState();
    return count;
  }

  // --- Found Pet Reports ---
  public createFoundReport(report: Omit<FoundPetReport, 'id' | 'reportedAt' | 'status'>): FoundPetReport {
    const newReport: FoundPetReport = {
      ...report,
      id: generateId('rep'),
      reportedAt: new Date().toISOString(),
      status: 'PENDING',
    };
    this.foundReports.unshift(newReport);
    this.saveState();
    return newReport;
  }

  public getFoundReports(): FoundPetReport[] {
    return [...this.foundReports];
  }
}

const DEMO_STORE_VERSION = 3;

const globalForDemoStore = globalThis as typeof globalThis & {
  __pawsDemoStore?: DemoStore;
  __pawsDemoStoreVersion?: number;
};

export const demoStore =
  globalForDemoStore.__pawsDemoStore &&
  globalForDemoStore.__pawsDemoStoreVersion === DEMO_STORE_VERSION
    ? globalForDemoStore.__pawsDemoStore
    : new DemoStore();

globalForDemoStore.__pawsDemoStore = demoStore;
globalForDemoStore.__pawsDemoStoreVersion = DEMO_STORE_VERSION;
