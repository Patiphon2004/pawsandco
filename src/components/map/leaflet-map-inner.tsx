'use client';

import React, { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Fix Leaflet's default marker asset paths in Webpack / Next.js
if (typeof window !== 'undefined') {
  delete (L.Icon.Default.prototype as any)._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
    iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  });
}

export interface MapFocusCircle {
  latitude: number;
  longitude: number;
  radius: number;
  trigger: number;
}

function ChangeView({
  center,
  zoom,
  focusTrigger,
  focusCircle,
}: {
  center: [number, number];
  zoom: number;
  focusTrigger?: number;
  focusCircle?: MapFocusCircle | null;
}) {
  const map = useMap();
  const [lat, lng] = center;
  const lastCenterRef = useRef<[number, number] | null>(null);
  const lastHandledTriggerRef = useRef<number>(focusTrigger ?? 0);
  const lastHandledCircleTriggerRef = useRef<number>(0);

  // Pan only when the target coordinate actually moves significantly (never fight manual user panning)
  useEffect(() => {
    const prev = lastCenterRef.current;
    lastCenterRef.current = [lat, lng];
    if (!prev) return;

    const delta = Math.hypot(prev[0] - lat, prev[1] - lng);
    if (delta > 0.0002) {
      map.panTo([lat, lng], { animate: true, duration: 0.4 });
    }
  }, [lat, lng, map]);

  // Execute flyTo ONLY when focusTrigger increments (fixes permanent flyTo loop on telemetry polls!)
  useEffect(() => {
    if (!focusTrigger || focusTrigger === lastHandledTriggerRef.current) return;
    lastHandledTriggerRef.current = focusTrigger;
    map.flyTo([lat, lng], zoom, { animate: true, duration: 0.5 });
  }, [focusTrigger, lat, lng, zoom, map]);

  useEffect(() => {
    if (!focusCircle || focusCircle.trigger === lastHandledCircleTriggerRef.current) return;
    lastHandledCircleTriggerRef.current = focusCircle.trigger;
    const bounds = L.latLng(focusCircle.latitude, focusCircle.longitude).toBounds(
      Math.max(focusCircle.radius, 50) * 2.4
    );
    map.fitBounds(bounds, {
      padding: [36, 36],
      maxZoom: 17,
      animate: true,
    });
  }, [focusCircle, map]);

  return null;
}

export function LeafletMapInner({
  children,
  center,
  zoom,
  focusTrigger,
  focusCircle,
}: {
  children?: React.ReactNode;
  center: [number, number];
  zoom: number;
  focusTrigger?: number;
  focusCircle?: MapFocusCircle | null;
}) {
  return (
    <MapContainer
      center={center}
      zoom={zoom}
      scrollWheelZoom={true}
      preferCanvas={true}
      className="h-full w-full z-0"
    >
      <ChangeView
        center={center}
        zoom={zoom}
        focusTrigger={focusTrigger}
        focusCircle={focusCircle}
      />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        keepBuffer={2}
        updateWhenZooming={false}
        updateWhenIdle={true}
      />
      {children}
    </MapContainer>
  );
}
