'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { LocationHistory, RouteStatistics } from '@/types';
import { api } from '@/lib/api-client';
import { calculateDistanceMeters } from '@/lib/utils';

const MAX_LOCATIONS_CACHE_ENTRIES = 20;
const locationsCache = new Map<string, LocationHistory[]>();

export function clearLocationsCache() {
  locationsCache.clear();
}

function setBoundedCache(key: string, value: LocationHistory[]) {
  if (locationsCache.has(key)) {
    locationsCache.delete(key);
  } else if (locationsCache.size >= MAX_LOCATIONS_CACHE_ENTRIES) {
    const oldest = locationsCache.keys().next().value;
    if (oldest) locationsCache.delete(oldest);
  }
  locationsCache.set(key, value);
}

function getLocationsSignature(list: LocationHistory[]): string {
  if (list.length === 0) return '0';
  const first = list[0];
  const last = list[list.length - 1];
  return `${list.length}|${first.id}:${first.timestamp}|${last.id}:${last.timestamp}:${last.latitude}:${last.longitude}`;
}

export function useLocations(petId: string, from?: string, to?: string) {
  const cacheKey = `${petId}|${from || ''}|${to || ''}`;
  const cached = locationsCache.get(cacheKey);

  const [locations, setLocations] = useState<LocationHistory[]>(() => cached ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(petId) && !cached);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchLocations = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!petId) {
        setLocations([]);
        setIsLoading(false);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const hasCache = locationsCache.has(cacheKey);
      if (!options?.silent && !hasCache) setIsLoading(true);
      setError(null);

      try {
        const res = await api.getPetHistory(petId, from, to, controller.signal);
        if (controller.signal.aborted) return;

        if (res.success && Array.isArray(res.data)) {
          const incomingLocations = res.data as LocationHistory[];
          setBoundedCache(cacheKey, incomingLocations);
          const nextSig = getLocationsSignature(incomingLocations);
          setLocations((prev) => (getLocationsSignature(prev) === nextSig ? prev : incomingLocations));
        } else if (res.error !== 'Request aborted') {
          setError(res.error || 'Failed to load telemetry');
        }
      } catch (err: any) {
        if (!controller.signal.aborted) {
          setError(err.message || 'Error fetching telemetry');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [petId, from, to, cacheKey]
  );

  useEffect(() => {
    const existing = locationsCache.get(cacheKey);
    if (existing) {
      setLocations(existing);
      setIsLoading(false);
    } else if (!petId) {
      setLocations([]);
      setIsLoading(false);
      return;
    } else {
      setLocations([]);
      setIsLoading(true);
    }

    void fetchLocations({ silent: Boolean(existing) });

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void fetchLocations({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const pollingId = window.setInterval(() => {
      if (!document.hidden) {
        void fetchLocations({ silent: true });
      }
    }, 15_000);

    return () => {
      abortRef.current?.abort();
      window.clearInterval(pollingId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchLocations, cacheKey, petId]);

  const statistics = useMemo<RouteStatistics>(() => {
    if (locations.length < 2) {
      return {
        petId,
        startDate: locations[0]?.timestamp || '',
        endDate: locations[0]?.timestamp || '',
        totalDistanceKm: 0,
        durationMinutes: 0,
        averageSpeedKmh: 0,
        maxSpeedKmh: 0,
        batteryConsumedPercent: 0,
        pointCount: locations.length,
      };
    }

    let totalMeters = 0;
    let maxSpeed = 0;
    let sumSpeed = 0;
    let speedCount = 0;

    for (let i = 1; i < locations.length; i++) {
      const prev = locations[i - 1];
      const curr = locations[i];
      const dist = calculateDistanceMeters(prev.latitude, prev.longitude, curr.latitude, curr.longitude);
      totalMeters += dist;

      if (curr.speed !== undefined) {
        maxSpeed = Math.max(maxSpeed, curr.speed);
        sumSpeed += curr.speed;
        speedCount++;
      }
    }

    const firstTime = new Date(locations[0].timestamp).getTime();
    const lastTime = new Date(locations[locations.length - 1].timestamp).getTime();
    const durationMin = Math.max(1, Math.round((lastTime - firstTime) / (1000 * 60)));

    const firstBat = locations[0].batteryLevel;
    const lastBat = locations[locations.length - 1].batteryLevel;
    const batUsed = Math.max(0, firstBat - lastBat);

    return {
      petId,
      startDate: locations[0].timestamp,
      endDate: locations[locations.length - 1].timestamp,
      totalDistanceKm: Number((totalMeters / 1000).toFixed(2)),
      durationMinutes: durationMin,
      averageSpeedKmh: speedCount > 0 ? Number((sumSpeed / speedCount).toFixed(1)) : 0,
      maxSpeedKmh: Number(maxSpeed.toFixed(1)),
      batteryConsumedPercent: batUsed,
      pointCount: locations.length,
    };
  }, [locations, petId]);

  return {
    locations,
    statistics,
    isLoading,
    error,
    refreshLocations: fetchLocations,
  };
}
