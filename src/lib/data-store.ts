import 'server-only';
import { demoStore } from '@/lib/demo-store';
import { isPostgresConfigured } from '@/lib/prisma';
import { getTelemetryStorageStatus } from '@/lib/telemetry-repository';
import {
  dbAddAlert,
  dbAddUser,
  dbCreateFoundReport,
  dbCreatePet,
  dbDeletePet,
  dbGetAlerts,
  dbGetDeviceById,
  dbGetDevices,
  dbGetIndoorAnchorsByPetId,
  dbGetLocationByMessageId,
  dbGetLocationsByPetId,
  dbGetPetByDeviceId,
  dbGetPetById,
  dbGetPetByQrId,
  dbGetPetForTelemetry,
  dbGetPets,
  dbGetSafeZonesByPetId,
  dbGetUserByEmail,
  dbGetUserById,
  dbGetUsers,
  dbGetUserWithAuthByEmail,
  dbMarkAllAlertsAsRead,
  dbPing,
  dbRecordLocation,
  dbUpdateDevice,
  dbUpdatePet,
  dbUpdateUser,
  dbUpsertIndoorAnchor,
  type TelemetryPet,
  type UserAuthRecord,
} from '@/lib/prisma-repository';
import type {
  Alert,
  Device,
  FoundPetReport,
  IndoorAnchorFingerprint,
  LocationHistory,
  Pet,
  SafeZone,
  User,
} from '@/types';

/**
 * Unified async data access layer:
 * - Uses PostgreSQL via Prisma ORM whenever a real DATABASE_URL is configured.
 * - Falls back seamlessly to local file-backed DemoStore (.runtime/*.json + .jsonl) for offline local dev.
 */
export const dataStore = {
  isPostgres: () => isPostgresConfigured(),

  async getStorageHealth() {
    if (isPostgresConfigured()) {
      const ok = await dbPing();
      return {
        status: ok ? ('postgresql_prisma' as const) : ('postgresql_unreachable' as const),
        persistent: ok,
      };
    }
    return getTelemetryStorageStatus();
  },

  // --- Users ---
  async getUsers(): Promise<User[]> {
    return isPostgresConfigured() ? dbGetUsers() : demoStore.getUsers();
  },
  async getUserById(id: string): Promise<User | undefined> {
    return isPostgresConfigured() ? dbGetUserById(id) : demoStore.getUserById(id);
  },
  async getUserByEmail(email: string): Promise<User | undefined> {
    return isPostgresConfigured() ? dbGetUserByEmail(email) : demoStore.getUserByEmail(email);
  },
  async getUserWithAuthByEmail(email: string): Promise<UserAuthRecord | undefined> {
    return isPostgresConfigured()
      ? dbGetUserWithAuthByEmail(email)
      : demoStore.getUserWithAuthByEmail(email);
  },
  async addUser(user: User, passwordHash?: string): Promise<User> {
    return isPostgresConfigured() ? dbAddUser(user, passwordHash) : demoStore.addUser(user, passwordHash);
  },
  async updateUser(id: string, updates: Partial<User>): Promise<User | null> {
    return isPostgresConfigured() ? dbUpdateUser(id, updates) : demoStore.updateUser(id, updates);
  },

  // --- Pets ---
  async getPets(userId?: string): Promise<Pet[]> {
    return isPostgresConfigured() ? dbGetPets(userId) : demoStore.getPets(userId);
  },
  async getPetById(id: string): Promise<Pet | undefined> {
    return isPostgresConfigured() ? dbGetPetById(id) : demoStore.getPetById(id);
  },
  async getPetByQrId(qrId: string): Promise<Pet | undefined> {
    return isPostgresConfigured() ? dbGetPetByQrId(qrId) : demoStore.getPetByQrId(qrId);
  },
  async getPetByDeviceId(deviceId: string): Promise<Pet | undefined> {
    return isPostgresConfigured() ? dbGetPetByDeviceId(deviceId) : demoStore.getPetByDeviceId(deviceId);
  },
  async getPetForTelemetry(deviceId: string): Promise<TelemetryPet | undefined> {
    return isPostgresConfigured() ? dbGetPetForTelemetry(deviceId) : demoStore.getPetForTelemetry(deviceId);
  },
  async createPet(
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
    return isPostgresConfigured() ? dbCreatePet(petData) : demoStore.createPet(petData);
  },
  async updatePet(id: string, updates: Partial<Pet>): Promise<Pet | null> {
    return isPostgresConfigured() ? dbUpdatePet(id, updates) : demoStore.updatePet(id, updates);
  },
  async deletePet(id: string): Promise<boolean> {
    return isPostgresConfigured() ? dbDeletePet(id) : demoStore.deletePet(id);
  },

  // --- Safe Zones ---
  async getSafeZonesByPetId(petId: string): Promise<SafeZone[]> {
    return isPostgresConfigured() ? dbGetSafeZonesByPetId(petId) : demoStore.getSafeZonesByPetId(petId);
  },

  // --- Locations ---
  async getLocationsByPetId(
    petId: string,
    options?: { limit?: number; from?: string; to?: string }
  ): Promise<LocationHistory[]> {
    return isPostgresConfigured()
      ? dbGetLocationsByPetId(petId, options)
      : demoStore.getLocationsByPetId(petId, options);
  },
  async getLocationByMessageId(deviceId: string, messageId: string): Promise<LocationHistory | undefined> {
    return isPostgresConfigured()
      ? dbGetLocationByMessageId(deviceId, messageId)
      : demoStore.getLocationByMessageId(deviceId, messageId);
  },
  async recordLocation(location: Omit<LocationHistory, 'id'>): Promise<LocationHistory> {
    return isPostgresConfigured() ? dbRecordLocation(location) : demoStore.recordLocation(location);
  },

  // --- Devices ---
  async getDevices(): Promise<Device[]> {
    return isPostgresConfigured() ? dbGetDevices() : demoStore.getDevices();
  },
  async getDeviceById(id: string): Promise<Device | undefined> {
    return isPostgresConfigured() ? dbGetDeviceById(id) : demoStore.getDeviceById(id);
  },
  async updateDevice(id: string, updates: Partial<Device>): Promise<Device | null> {
    return isPostgresConfigured() ? dbUpdateDevice(id, updates) : demoStore.updateDevice(id, updates);
  },

  // --- Indoor Anchors ---
  async getIndoorAnchorsByPetId(petId: string): Promise<IndoorAnchorFingerprint[]> {
    return isPostgresConfigured()
      ? dbGetIndoorAnchorsByPetId(petId)
      : demoStore.getIndoorAnchorsByPetId(petId);
  },
  async upsertIndoorAnchor(
    anchor: Omit<IndoorAnchorFingerprint, 'id' | 'updatedAt'>
  ): Promise<IndoorAnchorFingerprint> {
    return isPostgresConfigured()
      ? dbUpsertIndoorAnchor(anchor)
      : demoStore.upsertIndoorAnchor(anchor);
  },

  // --- Alerts ---
  async getAlerts(userId?: string): Promise<Alert[]> {
    return isPostgresConfigured() ? dbGetAlerts(userId) : demoStore.getAlerts(userId);
  },
  async addAlert(
    alert: Omit<Alert, 'id' | 'timestamp' | 'isRead'> & { timestamp?: string },
    dedupeWindowMs?: number
  ): Promise<Alert | null> {
    return isPostgresConfigured()
      ? dbAddAlert(alert, dedupeWindowMs)
      : demoStore.addAlert(alert, dedupeWindowMs);
  },
  async markAllAlertsAsRead(userId?: string): Promise<number> {
    return isPostgresConfigured()
      ? dbMarkAllAlertsAsRead(userId)
      : demoStore.markAllAlertsAsRead(userId);
  },

  // --- Found Pet Reports ---
  async createFoundReport(
    report: Omit<FoundPetReport, 'id' | 'reportedAt' | 'status'>
  ): Promise<FoundPetReport> {
    return isPostgresConfigured()
      ? dbCreateFoundReport(report)
      : demoStore.createFoundReport(report);
  },
};
