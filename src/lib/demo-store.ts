import {
  Pet,
  User,
  Device,
  SafeZone,
  LocationHistory,
  Alert,
  Vaccination,
  FoundPetReport,
  PublicPetProfile,
  IndoorAnchorFingerprint,
} from '@/types';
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

// Global singleton database store with atomic local JSON persistence for Demo Mode
class DemoStore {
  private pets: Pet[] = [];
  private users: User[] = [];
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
      this.devices = Array.isArray(saved.devices) && saved.devices.length > 0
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

  public addUser(user: User): User {
    this.users.push(user);
    this.saveState();
    return user;
  }

  public getUserById(id: string): User | undefined {
    return this.users.find((u) => u.id === id);
  }

  public getUserByEmail(email: string): User | undefined {
    return this.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  }

  public updateUser(id: string, updates: Partial<User>): User | null {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx === -1) return null;
    this.users[idx] = {
      ...this.users[idx],
      ...updates,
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
    return this.pets.find((p) => p.qrCodeId.toLowerCase() === qrId.toLowerCase());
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
    const id = `pet_${Date.now()}`;
    const qrCodeId = `QR-${petData.name.toUpperCase().slice(0, 4)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const now = new Date().toISOString();

    const photos = petData.photoUrls.map((url, i) => ({
      id: `photo_${id}_${i}`,
      petId: id,
      url,
      isPrimary: i === 0 || url === petData.primaryPhotoUrl,
      caption: `${petData.name} - Photo ${i + 1}`,
      createdAt: now,
    }));

    const initialZones: SafeZone[] = [];
    if (petData.initialSafeZone && petData.initialSafeZone.name.trim()) {
      const zone: SafeZone = {
        id: `zone_${id}_${Date.now()}`,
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
      id,
      qrCodeId,
      photos,
      safeZones: initialZones,
      vaccinations: [],
      isLost: false,
      publicProfile: {
        id: `pub_${id}`,
        petId: id,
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
      createdAt: now,
      updatedAt: now,
    };

    // Link device if provided
    if (petData.deviceId) {
      const dev = this.devices.find((d) => d.id === petData.deviceId);
      if (dev) newPet.device = dev;
    }

    this.pets.push(newPet);
    this.saveState();
    return newPet;
  }

  public updatePet(id: string, updates: Partial<Pet>): Pet | null {
    const idx = this.pets.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    this.pets[idx] = {
      ...this.pets[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    if (Array.isArray(updates.safeZones)) {
      this.safeZones = [
        ...this.safeZones.filter((z) => z.petId !== id),
        ...updates.safeZones.map((z) => ({
          ...z,
          petId: id,
          radius: Math.min(5000, Math.max(50, Number(z.radius) || 300)),
        })),
      ];
    }

    if (typeof updates.isLost === 'boolean' && this.pets[idx].publicProfile) {
      this.pets[idx].publicProfile = {
        ...this.pets[idx].publicProfile,
        isLost: updates.isLost,
      };
    }

    // Enforce 1-to-1 device binding when deviceId changes
    if (typeof updates.deviceId === 'string' && updates.deviceId.trim()) {
      const targetDeviceId = updates.deviceId.trim();
      this.pets.forEach((otherPet, otherIdx) => {
        if (otherIdx !== idx && otherPet.deviceId === targetDeviceId) {
          this.pets[otherIdx] = {
            ...otherPet,
            deviceId: undefined,
            device: undefined,
            updatedAt: new Date().toISOString(),
          };
        }
      });
      const linkedDevice = this.getDeviceById(targetDeviceId);
      if (linkedDevice) {
        this.pets[idx].device = linkedDevice;
      }
    }

    if (typeof updates.batterySaver === 'boolean' && this.pets[idx].deviceId) {
      const updatedDevice = this.updateDevice(this.pets[idx].deviceId!, {
        powerSaveMode: updates.batterySaver,
        updateIntervalSeconds: updates.batterySaver ? 300 : 10,
      });
      if (updatedDevice) this.pets[idx].device = updatedDevice;
    }

    this.saveState();
    return this.pets[idx];
  }

  public deletePet(id: string): boolean {
    const initialLen = this.pets.length;
    this.pets = this.pets.filter((p) => p.id !== id);
    this.safeZones = this.safeZones.filter((z) => z.petId !== id);
    if (this.pets.length < initialLen) {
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
    const newZone: SafeZone = {
      ...zone,
      id: `zone_${Date.now()}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.safeZones.push(newZone);

    // Update pet model copy as well
    const pet = this.getPetById(zone.petId);
    if (pet) {
      pet.safeZones.push(newZone);
    }

    return newZone;
  }

  public deleteSafeZone(id: string): boolean {
    this.safeZones = this.safeZones.filter((z) => z.id !== id);
    this.pets.forEach((p) => {
      p.safeZones = p.safeZones.filter((z) => z.id !== id);
    });
    return true;
  }

  // --- Vaccinations ---
  public getVaccinationsByPetId(petId: string): Vaccination[] {
    return this.vaccinations.filter((v) => v.petId === petId);
  }

  public addVaccination(vac: Omit<Vaccination, 'id'>): Vaccination {
    const newVac: Vaccination = {
      ...vac,
      id: `vac_${Date.now()}`,
    };
    this.vaccinations.push(newVac);

    const pet = this.getPetById(vac.petId);
    if (pet) {
      pet.vaccinations.push(newVac);
    }

    return newVac;
  }

  // --- Location Telemetry ---
  public getLocationsByPetId(petId: string): LocationHistory[] {
    return this.locations
      .filter((location) => location.petId === petId)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }

  public getLocationByMessageId(deviceId: string, messageId: string): LocationHistory | undefined {
    return this.locations.find(
      (location) => location.deviceId === deviceId && location.messageId === messageId
    );
  }

  public recordLocation(location: Omit<LocationHistory, 'id'>): LocationHistory {
    const newLoc: LocationHistory = {
      ...location,
      id: `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
    this.locations.push(newLoc);
    if (newLoc.deviceId) persistTelemetry(newLoc);

    // Update pet's latest location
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

  // --- Indoor Anchors (Auto-learned BLE & Wi-Fi Fingerprints) ---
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
      id: `anchor_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...anchor,
      bleMacs: Array.from(new Set(anchor.bleMacs)).slice(-24),
      wifiBssids: Array.from(new Set(anchor.wifiBssids)).slice(-24),
      updatedAt: now,
    };
    this.indoorAnchors.push(created);
    if (this.indoorAnchors.length > 30) {
      this.indoorAnchors = this.indoorAnchors.slice(-30);
    }
    this.saveState();
    return created;
  }

  public getPetByDeviceId(deviceId: string): Pet | undefined {
    return this.pets.find((pet) => pet.deviceId === deviceId);
  }

  public updateDevice(id: string, updates: Partial<Device>): Device | null {
    const idx = this.devices.findIndex((d) => d.id === id);
    if (idx === -1) return null;
    this.devices[idx] = {
      ...this.devices[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    return this.devices[idx];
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
      id: `alt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      isRead: false,
      timestamp: alert.timestamp || new Date(now).toISOString(),
    };
    this.alerts.unshift(created);
    if (this.alerts.length > 50) {
      this.alerts = this.alerts.slice(0, 50);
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

  public triggerSos(petId: string, location?: { latitude: number; longitude: number }): Alert {
    const pet = this.getPetById(petId);
    const newAlert: Alert = {
      id: `alt_sos_${Date.now()}`,
      userId: pet?.userId || 'usr_demo_01',
      petId,
      petName: pet?.name || 'Pet',
      petAvatarUrl: pet?.primaryPhotoUrl,
      type: 'SOS',
      title: '🚨 สัญญาณขอความช่วยเหลือฉุกเฉิน (SOS Emergency)',
      message: `เจ้าของกดส่งสัญญาณ SOS สำหรับ ${pet?.name || 'สัตว์เลี้ยง'} ตำแหน่งปัจจุบันส่งไปยังระบบแล้ว!`,
      severity: 'CRITICAL',
      isRead: false,
      timestamp: new Date().toISOString(),
      location: location || {
        latitude: pet?.latestLocation?.latitude || 13.7314,
        longitude: pet?.latestLocation?.longitude || 100.5590,
      },
    };
    this.alerts.unshift(newAlert);
    return newAlert;
  }

  // --- Found Pet Reports ---
  public createFoundReport(report: Omit<FoundPetReport, 'id' | 'reportedAt' | 'status'>): FoundPetReport {
    const newReport: FoundPetReport = {
      ...report,
      id: `rep_${Date.now()}`,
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

const DEMO_STORE_VERSION = 2;

// Keep one store per Node.js process, including across independently bundled
// Next.js route handlers and development hot reloads (recreate when class version bumps).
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
