'use client';

import React, { useEffect, useMemo } from 'react';
import { Polyline, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MapContainer } from './map-container';
import { SafeZoneCircle } from './safe-zone-circle';
import { LocationHistory, SafeZone } from '@/types';
import { formatDate } from '@/lib/utils';

export interface HistoryMapProps {
  locations: LocationHistory[];
  safeZones?: SafeZone[];
  className?: string;
}

function createEventDotIcon(color: string) {
  return L.divIcon({
    className: 'custom-event-marker',
    html: `<div style="background-color: ${color}; color: white; border-radius: 9999px; width: 18px; height: 18px; border: 2px solid white; box-shadow: 0 1px 3px rgba(0,0,0,0.3);"></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

const ROUTE_PATH_OPTIONS = {
  color: '#193D4F',
  weight: 4,
  opacity: 0.85,
  lineJoin: 'round' as const,
};

function FitRouteBounds({
  positions,
  routeKey,
}: {
  positions: [number, number][];
  routeKey: string;
}) {
  const map = useMap();

  useEffect(() => {
    if (positions.length === 0) return;
    if (positions.length === 1) {
      map.setView(positions[0], 16, { animate: true });
      return;
    }
    map.fitBounds(L.latLngBounds(positions), { padding: [56, 56], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, routeKey]);

  return null;
}

export const HistoryMap = React.memo(function HistoryMap({
  locations,
  safeZones = [],
  className = 'h-[500px] w-full rounded-2xl overflow-hidden shadow-card border border-surface-200',
}: HistoryMapProps) {
  const icons = useMemo(
    () => ({
      start: L.divIcon({
        className: 'custom-start-marker',
        html: `
          <div style="background-color: #10B981; color: white; border-radius: 9999px; padding: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.2); border: 2px solid white; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; font-size: 11px; font-weight: bold; transform: translateZ(0);">
            S
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
      end: L.divIcon({
        className: 'custom-end-marker',
        html: `
          <div style="background-color: #193D4F; color: white; border-radius: 9999px; padding: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.2); border: 2px solid white; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; font-size: 11px; font-weight: bold; transform: translateZ(0);">
            E
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
      events: {
        SOS_TRIGGERED: createEventDotIcon('#EF4444'),
        LEFT_ZONE: createEventDotIcon('#EF4444'),
        LOW_BATTERY: createEventDotIcon('#F59E0B'),
        ENTERED_ZONE: createEventDotIcon('#3B82F6'),
      } as Record<string, L.DivIcon>,
    }),
    []
  );

  const positions: [number, number][] = useMemo(
    () => locations.map((l) => [l.latitude, l.longitude]),
    [locations]
  );

  const eventLocations = useMemo(
    () =>
      locations.filter(
        (l) =>
          l.eventType === 'LEFT_ZONE' ||
          l.eventType === 'ENTERED_ZONE' ||
          l.eventType === 'LOW_BATTERY' ||
          l.eventType === 'SOS_TRIGGERED'
      ),
    [locations]
  );

  const activeZones = useMemo(
    () => safeZones.filter((zone) => zone.isActive),
    [safeZones]
  );

  if (locations.length === 0) {
    return (
      <div className={`${className} bg-surface-100 flex items-center justify-center text-surface-400`}>
        ไม่มีข้อมูลเส้นทางในวันที่เลือก
      </div>
    );
  }

  const startPoint = locations[0];
  const endPoint = locations[locations.length - 1];
  const center: [number, number] = [endPoint.latitude, endPoint.longitude];
  const routeKey = `${startPoint.id}|${endPoint.id}|${locations.length}`;

  return (
    <MapContainer center={center} zoom={15} className={className}>
      <FitRouteBounds positions={positions} routeKey={routeKey} />

      {activeZones.map((zone) => (
        <SafeZoneCircle
          key={`${zone.id}-${zone.radius}-${zone.latitude}-${zone.longitude}`}
          zone={zone}
        />
      ))}

      {/* Route Path Polyline */}
      {positions.length >= 2 && (
        <Polyline positions={positions} pathOptions={ROUTE_PATH_OPTIONS} />
      )}

      {/* Start Marker (only separate from End when > 1 point) */}
      {locations.length > 1 && (
        <Marker position={[startPoint.latitude, startPoint.longitude]} icon={icons.start}>
          <Popup>
            <div className="p-2 text-left text-xs">
              <p className="font-bold text-success-600">จุดเริ่มต้น (Start Point)</p>
              <p className="text-surface-500 mt-1">{formatDate(startPoint.timestamp, 'th')}</p>
              {startPoint.note && <p className="text-surface-600 mt-0.5">{startPoint.note}</p>}
            </div>
          </Popup>
        </Marker>
      )}

      {/* End / Single Point Marker */}
      <Marker position={[endPoint.latitude, endPoint.longitude]} icon={icons.end}>
        <Popup>
          <div className="p-2 text-left text-xs">
            <p className="font-bold text-primary">
              {locations.length === 1 ? 'ตำแหน่งที่บันทึกได้' : 'จุดสิ้นสุด (Latest Point)'}
            </p>
            <p className="text-surface-500 mt-1">{formatDate(endPoint.timestamp, 'th')}</p>
            {endPoint.note && <p className="text-surface-600 mt-0.5">{endPoint.note}</p>}
          </div>
        </Popup>
      </Marker>

      {/* Intermediate Event Markers */}
      {eventLocations.map((evt) => (
        <Marker
          key={evt.id}
          position={[evt.latitude, evt.longitude]}
          icon={icons.events[evt.eventType || 'ENTERED_ZONE'] || icons.events.ENTERED_ZONE}
        >
          <Popup>
            <div className="p-2 text-left text-xs">
              <p className="font-bold text-surface-900">{evt.eventType}</p>
              <p className="text-surface-500">{formatDate(evt.timestamp, 'th')}</p>
              {evt.note && <p className="text-surface-700 mt-1">{evt.note}</p>}
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
});
