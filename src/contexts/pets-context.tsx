'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Pet } from '@/types';
import { api } from '@/lib/api-client';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';

export interface PetsContextType {
  pets: Pet[];
  isLoading: boolean;
  error: string | null;
  refreshPets: (options?: { silent?: boolean }) => Promise<void>;
  createPet: (petData: any) => Promise<{ success: boolean; data?: Pet; error?: string }>;
  updatePet: (
    id: string,
    updates: any,
    options?: { silent?: boolean }
  ) => Promise<{ success: boolean; data?: Pet; error?: string }>;
  deletePet: (id: string) => Promise<{ success: boolean; error?: string }>;
}

const PetsContext = createContext<PetsContextType | undefined>(undefined);

/**
 * Fast O(N) structural fingerprint covering all live-changing telemetry, device, and profile fields
 * without running expensive JSON.stringify over large base64 images.
 */
function getPetsFingerprint(list: Pet[]): string {
  return list
    .map((p) => {
      const zoneSig = (p.safeZones || [])
        .map((z) => `${z.id}:${z.name}:${z.radius}:${z.latitude}:${z.longitude}:${z.isActive ? 1 : 0}`)
        .join(',');
      const vacSig = (p.vaccinations || [])
        .map((v) => `${v.id}:${v.vaccineName}:${v.administeredDate}`)
        .join(',');
      const photoSig = `${p.primaryPhotoUrl?.length ?? 0}:${p.primaryPhotoUrl?.slice(-16) ?? ''}:${p.photos?.length ?? 0}`;
      return [
        p.id,
        p.name,
        p.breed,
        p.age,
        p.weight,
        p.healthNotes ?? '',
        p.updatedAt,
        p.isLost ? 1 : 0,
        p.batterySaver ? 1 : 0,
        p.proAlerts ? 1 : 0,
        p.deviceId ?? '',
        p.device?.isOnline ? 1 : 0,
        p.device?.batteryLevel ?? '',
        p.device?.batteryVoltage ?? '',
        p.device?.signalStrength ?? '',
        p.device?.gpsStatus ?? '',
        p.device?.networkType ?? '',
        p.device?.locationSource ?? '',
        p.device?.lastSeenAt ?? '',
        p.latestLocation?.id ?? '',
        p.latestLocation?.timestamp ?? '',
        p.latestLocation?.latitude ?? '',
        p.latestLocation?.longitude ?? '',
        p.latestLocation?.locationSource ?? '',
        p.publicProfile?.isLost ? 1 : 0,
        p.publicProfile?.contactPhone ?? '',
        photoSig,
        vacSig,
        zoneSig,
      ].join('|');
    })
    .join('||');
}

export function PetsProvider({ children }: { children: React.ReactNode }) {
  const { user, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const [pets, setPets] = useState<Pet[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const lastFingerprintRef = useRef<string>('');
  const mutationVersionRef = useRef<number>(0);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const fetchPets = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user) {
        setPets([]);
        setIsLoading(false);
        return;
      }

      // Deduplicate concurrent calls within the single shared provider
      if (inFlightRef.current && options?.silent) {
        return inFlightRef.current;
      }

      if (!options?.silent) setIsLoading(true);
      setError(null);

      const startMutationVersion = mutationVersionRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const task = (async () => {
        try {
          const res = await api.getPets(controller.signal);
          if (!isMountedRef.current || controller.signal.aborted) return;

          // Discard stale response if a local create/update/delete finished while this fetch was in-flight
          if (mutationVersionRef.current !== startMutationVersion) return;

          if (res.success && Array.isArray(res.data)) {
            const incomingPets = res.data as Pet[];
            const nextFp = getPetsFingerprint(incomingPets);
            if (nextFp !== lastFingerprintRef.current) {
              lastFingerprintRef.current = nextFp;
              setPets(incomingPets);
            }
          } else if (res.error !== 'Request aborted') {
            setError(res.error || 'Failed to load pets');
          }
        } catch (err: any) {
          if (isMountedRef.current && !controller.signal.aborted) {
            setError(err.message || 'Error connecting to server');
          }
        } finally {
          if (isMountedRef.current && !controller.signal.aborted) {
            setIsLoading(false);
          }
          inFlightRef.current = null;
        }
      })();

      inFlightRef.current = task;
      return task;
    },
    [user]
  );

  // Reset cache immediately on user change and run ONE shared polling timer for the entire app shell
  useEffect(() => {
    if (authLoading) return;

    lastFingerprintRef.current = '';
    if (!user) {
      setPets([]);
      setIsLoading(false);
      return;
    }

    void fetchPets({ silent: false });

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void fetchPets({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const pollingId = window.setInterval(() => {
      if (!document.hidden) {
        void fetchPets({ silent: true });
      }
    }, 10_000);

    return () => {
      window.clearInterval(pollingId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      abortRef.current?.abort();
    };
  }, [user?.id, authLoading, fetchPets, user]);

  const createPet = useCallback(
    async (petData: any): Promise<{ success: boolean; data?: Pet; error?: string }> => {
      try {
        const res = await api.createPet(petData);
        if (res.success && res.data) {
          mutationVersionRef.current += 1;
          setPets((prev) => {
            const next = [...prev, res.data];
            lastFingerprintRef.current = getPetsFingerprint(next);
            return next;
          });
          showToast({
            type: 'success',
            title: 'เพิ่มสัตว์เลี้ยงสำเร็จ',
            message: `ลงทะเบียน ${res.data.name} เข้าสู่ระบบแล้ว`,
          });
          return { success: true, data: res.data };
        }
        return { success: false, error: res.error };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },
    [showToast]
  );

  const updatePet = useCallback(
    async (
      id: string,
      updates: any,
      options?: { silent?: boolean }
    ): Promise<{ success: boolean; data?: Pet; error?: string }> => {
      try {
        const res = await api.updatePet(id, updates);
        if (res.success && res.data) {
          mutationVersionRef.current += 1;
          setPets((prev) => {
            const next = prev.map((p) => (p.id === id ? res.data : p));
            lastFingerprintRef.current = getPetsFingerprint(next);
            return next;
          });
          if (!options?.silent) {
            showToast({
              type: 'success',
              title: 'อัปเดตข้อมูลสำเร็จ',
              message: `บันทึกข้อมูลของ ${res.data.name} เรียบร้อยแล้ว`,
            });
          }
          return { success: true, data: res.data };
        }
        return { success: false, error: res.error };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },
    [showToast]
  );

  const deletePet = useCallback(
    async (id: string): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = await api.deletePet(id);
        if (res.success) {
          mutationVersionRef.current += 1;
          setPets((prev) => {
            const next = prev.filter((p) => p.id !== id);
            lastFingerprintRef.current = getPetsFingerprint(next);
            return next;
          });
          showToast({
            type: 'info',
            title: 'ลบข้อมูลสำเร็จ',
            message: 'ลบข้อมูลสัตว์เลี้ยงออกจากระบบแล้ว',
          });
          return { success: true };
        }
        return { success: false, error: res.error };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },
    [showToast]
  );

  const value = useMemo(
    () => ({
      pets,
      isLoading,
      error,
      refreshPets: fetchPets,
      createPet,
      updatePet,
      deletePet,
    }),
    [pets, isLoading, error, fetchPets, createPet, updatePet, deletePet]
  );

  return <PetsContext.Provider value={value}>{children}</PetsContext.Provider>;
}

export function usePetsContext(): PetsContextType {
  const ctx = useContext(PetsContext);
  if (!ctx) {
    throw new Error('usePets must be used within a PetsProvider');
  }
  return ctx;
}
