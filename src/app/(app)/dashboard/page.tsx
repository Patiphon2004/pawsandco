'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePets } from '@/hooks/use-pets';
import { useToast } from '@/contexts/toast-context';
import { TrackingMap } from '@/components/map/dynamic-tracking-map';
import { ConfirmDialog } from '@/components/ui/dialog';
import { SafeZoneDialog } from '@/components/pets/safe-zone-dialog';
import {
  AlertTriangle,
  ArrowRight,
  Battery,
  Bell,
  CheckCircle2,
  ExternalLink,
  LocateFixed,
  MapPin,
  PawPrint,
  Plus,
  ShieldCheck,
  Signal,
  Zap,
} from 'lucide-react';
import { cn, calculateDistanceMeters, formatDistance, formatTimeAgo } from '@/lib/utils';
import type { MapFocusCircle } from '@/components/map/leaflet-map-inner';

export default function DashboardPage() {
  const { pets, isLoading, updatePet } = usePets();
  const { showToast } = useToast();
  const [selectedPetId, setSelectedPetId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const petParam = new URLSearchParams(window.location.search).get('pet');
      if (petParam) return petParam;
    }
    return '';
  });
  const [sosPetId, setSosPetId] = useState<string | null>(null);
  const [showSafeZoneDialog, setShowSafeZoneDialog] = useState(false);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [focusCircle, setFocusCircle] = useState<MapFocusCircle | null>(null);

  useEffect(() => {
    if (pets.length > 0 && (!selectedPetId || !pets.some((pet) => pet.id === selectedPetId))) {
      setSelectedPetId(pets[0].id);
    }
  }, [pets, selectedPetId]);

  const activePet = useMemo(
    () => pets.find((pet) => pet.id === selectedPetId) || pets[0],
    [pets, selectedPetId]
  );

  const activeBattery = activePet?.device?.batteryLevel ?? activePet?.latestLocation?.batteryLevel ?? null;
  const activeBatteryVoltage = activePet?.device?.batteryVoltage ?? activePet?.latestLocation?.batteryVoltage ?? null;
  const activeOnline = Boolean(activePet?.device?.isOnline);
  const activeLastSeen = activePet?.device?.lastSeenAt || activePet?.latestLocation?.receivedAt || activePet?.latestLocation?.timestamp;

  const handleTogglePowerSave = async () => {
    if (!activePet) return;
    const nextState = !activePet.batterySaver;
    const res = await updatePet(activePet.id, { batterySaver: nextState }, { silent: true });
    if (!res.success) {
      showToast({
        type: 'error',
        title: 'อัปเดตโหมดประหยัดพลังงานไม่สำเร็จ',
        message: res.error || 'กรุณาลองใหม่อีกครั้ง',
      });
      return;
    }
    showToast({
      type: 'info',
      title: nextState ? 'เปิดโหมดประหยัดพลังงานแล้ว' : 'ปิดโหมดประหยัดพลังงานแล้ว',
      message: activeOnline
        ? nextState
          ? 'บอร์ดจะปรับรอบส่งเป็นทุก 5 นาทีในรอบซิงก์ถัดไป'
          : 'บอร์ดจะอัปเดตตำแหน่งตามรอบปกติในรอบซิงก์ถัดไป'
        : 'บันทึกค่าไว้ในระบบแล้ว แต่บอร์ดกำลังออฟไลน์ (จะซิงก์เมื่อบอร์ดกลับมาออนไลน์)',
    });
  };

  const handleRingBuzzer = () => {
    if (!activePet) return;
    if (!activeOnline) {
      showToast({
        type: 'warning',
        title: 'ไม่สามารถส่งคำสั่งได้ (บอร์ดออฟไลน์)',
        message: `ปลอกคอของ ${activePet.name} ไม่ได้เชื่อมต่ออยู่ในขณะนี้ กรุณาตรวจสอบไฟเลี้ยงหรืออินเทอร์เน็ตของบอร์ด`,
      });
      return;
    }
    showToast({
      type: 'info',
      title: 'ยังไม่ได้ติดตั้งโมดูลลำโพง Buzzer บนบอร์ด',
      message: 'บอร์ด LILYGO ต้นแบบปัจจุบันยังไม่มีลำโพง Buzzer ต่ออยู่ (รองรับเฉพาะการติดตาม GPS/BLE/Wi-Fi)',
    });
  };

  const handleFocusLocation = () => {
    if (!activePet) return;
    setFocusTrigger((prev) => prev + 1);
    showToast({
      type: 'info',
      title: 'โฟกัสตำแหน่ง',
      message: activePet.latestLocation
        ? `เลื่อนแผนที่ไปยังตำแหน่งล่าสุดของ ${activePet.name}`
        : `ยังไม่มีพิกัดล่าสุดของ ${activePet.name}`,
    });
  };

  const handleToggleSos = async () => {
    if (!activePet) return;
    if (activePet.isLost) {
      const res = await updatePet(activePet.id, { isLost: false }, { silent: true });
      if (!res.success) {
        showToast({
          type: 'error',
          title: 'ยกเลิกโหมดฉุกเฉินไม่สำเร็จ',
          message: res.error || 'กรุณาลองใหม่อีกครั้ง',
        });
        return;
      }
      showToast({
        type: 'success',
        title: 'ยกเลิกโหมดฉุกเฉินแล้ว',
        message: `${activePet.name} กลับสู่สถานะปกติเรียบร้อยแล้ว`,
      });
    } else {
      setSosPetId(activePet.id);
    }
  };

  const handleConfirmSos = async () => {
    if (!sosPetId) return;
    const targetPet = pets.find((pet) => pet.id === sosPetId);
    const res = await updatePet(sosPetId, { isLost: true }, { silent: true });
    setSosPetId(null);
    if (!res.success) {
      showToast({
        type: 'error',
        title: 'เปิดโหมดตามหาไม่สำเร็จ',
        message: res.error || 'กรุณาลองใหม่อีกครั้ง',
      });
      return;
    }
    showToast({
      type: 'error',
      title: 'เปิดโหมดตามหาน้องแล้ว',
      message: activeOnline
        ? `บอร์ดของ ${targetPet?.name || 'น้อง'} จะเร่งรอบส่งพิกัดฉุกเฉิน และหน้า QR Tag แสดงประกาศตามหาด่วนแล้ว`
        : `หน้า QR Tag แสดงประกาศตามหาด่วนแล้ว (บอร์ดกำลังออฟไลน์ จะเร่งรอบส่งทันทีที่กลับมาเชื่อมต่อ)`,
      duration: 6000,
    });
  };

  const safeZoneStatus = useMemo(() => {
    const activeSafeZones = (activePet?.safeZones || []).filter((z) => z.isActive);
    if (activeSafeZones.length === 0) return null;
    const loc = activePet?.latestLocation;
    if (!loc) {
      return {
        zone: activeSafeZones[0],
        distanceMeters: null as number | null,
        isInside: null as boolean | null,
      };
    }
    const evaluated = activeSafeZones.map((zone) => {
      const distanceMeters = calculateDistanceMeters(
        loc.latitude,
        loc.longitude,
        zone.latitude,
        zone.longitude
      );
      return { zone, distanceMeters, isInside: distanceMeters <= zone.radius };
    });
    const insideMatches = evaluated
      .filter((item) => item.isInside)
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
    if (insideMatches.length > 0) {
      return insideMatches[0];
    }
    return evaluated.sort((a, b) => a.distanceMeters - b.distanceMeters)[0];
  }, [activePet?.safeZones, activePet?.latestLocation]);

  const primarySafeZone = safeZoneStatus?.zone;

  return (
    <div className="space-y-4 text-neutral-900 selection:bg-neutral-900 selection:text-white">
      {/* ================= COMPACT HEADER ================= */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3 border-b border-neutral-200/80 gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">
            ติดตามสัตว์เลี้ยง
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            ดูตำแหน่งสดและสถานะปลอกคอแบบเรียลไทม์
          </p>
        </div>

        <div>
          <Link href="/pets/new">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#181a20] hover:bg-neutral-800 text-white font-medium text-xs shadow-xs transition-all active:scale-[0.98]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>เพิ่มสัตว์เลี้ยง</span>
            </button>
          </Link>
        </div>
      </section>

      {/* ================= MAIN 2-COLUMN DISPLAY ================= */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* ================= LEFT: EXPANSIVE LIVE MAP ================= */}
        <div className="lg:col-span-7 xl:col-span-8 bg-white rounded-3xl border border-neutral-200/80 shadow-[0_2px_12px_rgba(0,0,0,0.03)] overflow-hidden relative flex flex-col min-h-[520px] lg:min-h-[620px]">
          {/* Top Floating Map Badge (Reflects real online/offline status) */}
          <div className="absolute top-4 right-4 z-20 pointer-events-none">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/95 backdrop-blur-md border border-neutral-200/80 shadow-xs text-xs font-semibold text-neutral-800">
              {activeOnline ? (
                <>
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  <span>กำลังติดตามสด</span>
                </>
              ) : (
                <>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                  <span className="text-amber-800">บอร์ดออฟไลน์ (ตำแหน่งล่าสุด)</span>
                </>
              )}
            </div>
          </div>

          {/* Leaflet Live Map */}
          <div className="w-full h-full flex-1 relative">
            <TrackingMap
              pets={pets}
              selectedPetId={selectedPetId}
              onSelectPet={setSelectedPetId}
              focusTrigger={focusTrigger}
              focusCircle={focusCircle}
              className="h-full min-h-[520px] lg:min-h-[620px] w-full"
            />
          </div>

          {/* Bottom Floating Map Card */}
          <div className="absolute bottom-4 left-4 right-4 z-20 pointer-events-auto">
            <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-neutral-200/90 p-3.5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-neutral-600 flex-shrink-0" />
                <span className="font-semibold text-neutral-800 truncate">
                  {activePet?.latestLocation
                    ? activePet.latestLocation.address ||
                      `พิกัดจริง: ${activePet.latestLocation.latitude.toFixed(6)}, ${activePet.latestLocation.longitude.toFixed(6)} (${
                        activePet.latestLocation.locationSource === 'BLE'
                          ? 'Bluetooth BLE อัตโนมัติ'
                          : activePet.latestLocation.locationSource === 'WIFI'
                            ? 'Wi-Fi ในอาคารอัตโนมัติ'
                            : activePet.latestLocation.locationSource === 'GPS_BLE'
                              ? 'GPS + Bluetooth'
                              : 'GPS ดาวเทียม'
                      })`
                    : 'รอรับพิกัดจริงจากบอร์ด LILYGO T-SIM7080G-S3...'}
                </span>
              </div>
              <span className="text-[11px] text-neutral-500 flex-shrink-0 font-medium">
                {activePet?.latestLocation?.timestamp
                  ? `อัปเดต ${new Date(activePet.latestLocation.timestamp).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} ${new Date(activePet.latestLocation.timestamp).toLocaleTimeString('th-TH')} (${formatTimeAgo(activePet.latestLocation.timestamp, 'th')})`
                  : 'ยังไม่มีพิกัด'}
              </span>
            </div>
          </div>
        </div>

        {/* ================= RIGHT: SINGLE UNIFIED PET CARD ================= */}
        <aside className="lg:col-span-5 xl:col-span-4 bg-white rounded-3xl border border-neutral-200/80 p-5 sm:p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex flex-col justify-between min-h-[520px] lg:min-h-[620px]">
          {/* 1. PET SWITCHER TABS */}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
              เลือกสัตว์เลี้ยง
            </p>
            <div className="grid grid-cols-2 gap-2 p-1 bg-neutral-100/80 rounded-2xl">
              {pets.map((pet) => {
                const isSelected = pet.id === activePet?.id;
                return (
                  <button
                    key={pet.id}
                    type="button"
                    onClick={() => setSelectedPetId(pet.id)}
                    className={cn(
                      'py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all',
                      isSelected
                        ? 'bg-white text-neutral-900 shadow-xs'
                        : 'text-neutral-500 hover:text-neutral-900'
                    )}
                  >
                    <span
                      className={cn(
                        'w-2 h-2 rounded-full flex-shrink-0',
                        pet.isLost
                          ? 'bg-red-500'
                          : Boolean(pet.device?.isOnline)
                          ? 'bg-emerald-500'
                          : 'bg-neutral-300'
                      )}
                    />
                    <span className="truncate">{pet.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. ACTIVE PET HERO & STATUS */}
          {activePet && (
            <div className="my-auto py-4 text-center">
              {/* Pet Photo */}
              <div className="relative inline-block mx-auto">
                {activePet.primaryPhotoUrl ? (
                  <img
                    src={activePet.primaryPhotoUrl}
                    alt={activePet.name}
                    className="w-20 h-20 rounded-2xl object-cover border-2 border-neutral-100 shadow-xs mx-auto"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-neutral-100 border-2 border-neutral-200 flex items-center justify-center text-neutral-400 mx-auto">
                    <PawPrint className="w-8 h-8" />
                  </div>
                )}
                <span
                  className={cn(
                    'absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white',
                    activePet.isLost
                      ? 'bg-red-500'
                      : activeOnline
                      ? 'bg-emerald-500'
                      : 'bg-neutral-300'
                  )}
                />
              </div>

              {/* Name & Breed */}
              <h2 className="text-2xl font-extrabold text-neutral-900 mt-2.5 tracking-tight">
                {activePet.name}
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                {activePet.breed}
              </p>

              {/* Main Status Chip (Evaluated from real Haversine distance) */}
              <div className="mt-3 flex justify-center">
                {activePet.isLost ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    กำลังค้นหา / โหมดฉุกเฉิน
                  </span>
                ) : safeZoneStatus ? (
                  <button
                    type="button"
                    onClick={() => setShowSafeZoneDialog(true)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition',
                      safeZoneStatus.isInside === false
                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                        : safeZoneStatus.isInside === true
                          ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200/80'
                          : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border-neutral-200'
                    )}
                    title="คลิกเพื่อปรับรัศมีพื้นที่ปลอดภัย"
                  >
                    <span
                      className={cn(
                        'w-2 h-2 rounded-full',
                        safeZoneStatus.isInside === false
                          ? 'bg-amber-500'
                          : safeZoneStatus.isInside === true
                            ? 'bg-emerald-500'
                            : 'bg-neutral-400'
                      )}
                    />
                    <span>
                      {safeZoneStatus.isInside === false && safeZoneStatus.distanceMeters !== null
                        ? `อยู่นอกเขต ${safeZoneStatus.zone.name} (ห่าง ${formatDistance(safeZoneStatus.distanceMeters)})`
                        : safeZoneStatus.isInside === true && safeZoneStatus.distanceMeters !== null
                          ? `อยู่ในเขต ${safeZoneStatus.zone.name} (ห่าง ${formatDistance(safeZoneStatus.distanceMeters)})`
                          : `${safeZoneStatus.zone.name} (รัศมี ${safeZoneStatus.zone.radius.toLocaleString()} ม. — รอพิกัด)`}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSafeZoneDialog(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border border-neutral-200 transition"
                  >
                    <span className="w-2 h-2 rounded-full bg-neutral-400" />
                    <span>ยังไม่ได้กำหนดรัศมี (คลิกตั้งค่า)</span>
                  </button>
                )}
              </div>

              {/* 2 Clean Stat Boxes (100% Real Telemetry) */}
              <div className="grid grid-cols-2 gap-3 mt-5 text-left">
                <div className="p-3.5 rounded-2xl bg-neutral-50/80 border border-neutral-200/70">
                  <div className="flex items-center justify-between text-xs text-neutral-500">
                    <span>แบตเตอรี่</span>
                    <Battery
                      className={cn(
                        'w-4 h-4',
                        activeBattery === null
                          ? 'text-neutral-400'
                          : activeBattery > 20
                            ? 'text-emerald-600'
                            : 'text-amber-600'
                      )}
                    />
                  </div>
                  <p className="text-lg font-extrabold text-neutral-900 mt-1">
                    {activeBattery !== null ? `${activeBattery}%` : '—'}
                  </p>
                  <p className="text-[10px] text-neutral-500 mt-0.5 font-medium truncate">
                    {activeBattery === null
                      ? 'รอข้อมูลจากบอร์ด'
                      : !activeOnline
                        ? `ค่าล่าสุด${activeBatteryVoltage ? ` (${activeBatteryVoltage.toFixed(2)}V)` : ''}`
                        : activeBattery <= 20
                          ? 'ควรชาร์จไฟทันที'
                          : activeBatteryVoltage
                            ? `แรงดัน ${activeBatteryVoltage.toFixed(2)}V`
                            : 'แบตเตอรี่ปกติ'}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-neutral-50/80 border border-neutral-200/70">
                  <div className="flex items-center justify-between text-xs text-neutral-500">
                    <span>สัญญาณ</span>
                    <Signal className={cn('w-4 h-4', activeOnline ? 'text-blue-600' : 'text-neutral-400')} />
                  </div>
                  <p className="text-lg font-extrabold text-neutral-900 mt-1">
                    {activeOnline ? 'ออนไลน์' : 'ออฟไลน์'}
                  </p>
                  <p className="text-[10px] text-neutral-500 mt-0.5 font-medium truncate">
                    {activeOnline
                      ? activePet.device?.gpsStatus === 'SEARCHING'
                        ? 'ออนไลน์ (กำลังหา GPS/ในอาคาร)'
                        : `${activePet.device?.networkType || 'WIFI'} • ${activePet.device?.signalStrength ?? 0}%`
                      : activeLastSeen
                        ? `ขาดสัญญาณ (${formatTimeAgo(activeLastSeen, 'th')})`
                        : 'ยังไม่ได้รับสัญญาณ'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* 3. QUICK ACTION BUTTONS */}
          <div className="space-y-2 pt-2 border-t border-neutral-100">
            {/* Call / Ring Collar Button */}
            <button
              type="button"
              onClick={handleRingBuzzer}
              className="w-full py-3 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-900 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              <Bell className="w-4 h-4 text-neutral-700" />
              <span>ส่งเสียงเรียกปลอกคอ</span>
            </button>

            {/* Safe Zone Radius Configuration Button */}
            <button
              type="button"
              onClick={() => setShowSafeZoneDialog(true)}
              className="w-full py-3 px-4 rounded-xl border border-indigo-200 bg-indigo-50/60 hover:bg-indigo-100/70 text-indigo-900 font-semibold text-xs sm:text-sm flex items-center justify-between gap-2 transition-all active:scale-[0.99]"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-600" />
                <span>กำหนดรัศมีพื้นที่ปลอดภัย</span>
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200/80">
                {primarySafeZone ? `${primarySafeZone.radius.toLocaleString()} ม.` : 'ตั้งค่า'}
              </span>
            </button>

            {/* Locate Button */}
            <button
              type="button"
              onClick={handleFocusLocation}
              className="w-full py-3 px-4 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-neutral-800 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              <LocateFixed className="w-4 h-4 text-neutral-600" />
              <span>โฟกัสตำแหน่งบนแผนที่</span>
            </button>

            {/* Power Saver Toggle Row */}
            <div className="flex items-center justify-between py-2 px-3 rounded-xl bg-neutral-50/60 border border-neutral-200/60">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-neutral-500" />
                <span className="text-xs font-semibold text-neutral-700">
                  โหมดประหยัดแบตเตอรี่
                </span>
              </div>
              <button
                type="button"
                onClick={handleTogglePowerSave}
                aria-label="Toggle Power Saver"
                className={cn(
                  'w-10 h-5 rounded-full p-0.5 transition-colors duration-200 ease-in-out',
                  activePet?.batterySaver ? 'bg-[#181a20]' : 'bg-neutral-300'
                )}
              >
                <div
                  className={cn(
                    'w-4 h-4 rounded-full bg-white shadow-xs transition-transform duration-200 ease-in-out',
                    activePet?.batterySaver ? 'translate-x-5' : 'translate-x-0'
                  )}
                />
              </button>
            </div>

            {/* SOS / Lost Pet Button */}
            <button
              type="button"
              onClick={handleToggleSos}
              className={cn(
                'w-full py-3 px-4 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-xs active:scale-[0.99]',
                activePet?.isLost
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-red-600 hover:bg-red-700 text-white'
              )}
            >
              {activePet?.isLost ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>ยกเลิกโหมดฉุกเฉิน (พบตัวน้องแล้ว)</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>แจ้งสัตว์เลี้ยงหาย / ส่งสัญญาณฉุกเฉิน</span>
                </>
              )}
            </button>

            {/* When SOS is active, show quick link to public QR page */}
            {activePet?.isLost && (
              <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-left space-y-1">
                <p className="text-[11px] font-bold text-red-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                  <span>โหมดฉุกเฉินกำลังทำงาน</span>
                </p>
                <p className="text-[10px] text-red-700">
                  หน้าป้ายชื่อที่คนสแกนจะขึ้นประกาศตามหาด่วนทันที
                </p>
                <a
                  href={`/p/${activePet.qrCodeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 hover:text-red-900 underline pt-0.5"
                >
                  <span>กดดูหน้าป้ายชื่อที่คนสแกนเห็น</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            {/* View History Link */}
            <div className="pt-2 text-center">
              <Link
                href="/history"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-500 hover:text-black transition-colors"
              >
                <span>ดูประวัติการเดินทางย้อนหลัง</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </aside>
      </section>

      {/* Safe Zone Radius Configuration Dialog */}
      <SafeZoneDialog
        isOpen={showSafeZoneDialog}
        onClose={() => setShowSafeZoneDialog(false)}
        pet={activePet || null}
        onZoneSaved={(savedZone) => {
          setFocusCircle({
            latitude: savedZone.latitude,
            longitude: savedZone.longitude,
            radius: savedZone.radius,
            trigger: Date.now(),
          });
        }}
        onSave={(id, updates) => updatePet(id, updates, { silent: true })}
      />

      {/* SOS Confirmation Dialog */}
      <ConfirmDialog
        isOpen={!!sosPetId}
        onClose={() => setSosPetId(null)}
        onConfirm={handleConfirmSos}
        title="ยืนยันการเปิดโหมดตามหาสัตว์เลี้ยง"
        description={`คุณต้องการเปิดสถานะฉุกเฉินสำหรับ ${activePet?.name || 'น้องหมา'} หรือไม่? ระบบจะส่งพิกัดดาวเทียมแบบต่อเนื่องเพื่อช่วยค้นหา`}
        confirmLabel="เปิดโหมดฉุกเฉินทันที"
        cancelLabel="ยกเลิก"
        variant="danger"
      />
    </div>
  );
}
