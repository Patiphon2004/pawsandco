'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { usePets } from '@/hooks/use-pets';
import { useLocations } from '@/hooks/use-locations';
import { useLanguage } from '@/contexts/language-context';
import { HistoryMap } from '@/components/map/dynamic-history-map';
import { Card } from '@/components/ui/card';
import {
  AlertTriangle,
  Battery,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Clock3,
  Footprints,
  Lightbulb,
  Navigation,
  PawPrint,
  Route,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { LocationHistory } from '@/types';
import { cn } from '@/lib/utils';

type SheetMode = 'collapsed' | 'peek' | 'expanded';

function getEventPresentation(event: LocationHistory) {
  if (event.eventType === 'LEFT_ZONE') {
    return { label: 'ออกจากพื้นที่ปลอดภัย', tone: 'danger', Icon: AlertTriangle };
  }
  if (event.eventType === 'ENTERED_ZONE') {
    return { label: 'กลับเข้าสู่พื้นที่ปลอดภัย', tone: 'success', Icon: ShieldCheck };
  }
  if (event.eventType === 'STOPPED' || event.eventType === 'AT_REST') {
    return { label: 'หยุดพัก', tone: 'secondary', Icon: Clock3 };
  }
  return { label: event.note || 'กำลังเคลื่อนไหว', tone: 'primary', Icon: Footprints };
}

function getLocalDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function HistoryPage() {
  const { pets } = usePets();
  const { t, locale } = useLanguage();
  const [selectedPetId, setSelectedPetId] = useState('');
  // Empty string means "all recent dates" so historical telemetry is immediately visible; choosing a date filters that local day
  const [selectedDate, setSelectedDate] = useState<string>('');
  
  // Sheet mode: 'collapsed' (slides down, compact bar), 'peek' (half), 'expanded' (full)
  const [sheetMode, setSheetMode] = useState<SheetMode>('peek');
  const [touchStartY, setTouchStartY] = useState<number | null>(null);
  
  // Desktop timeline visibility toggle
  const [desktopPanelOpen, setDesktopPanelOpen] = useState(true);

  const { fromIso, toIso } = useMemo(() => {
    if (!selectedDate) return { fromIso: undefined, toIso: undefined };
    const start = new Date(`${selectedDate}T00:00:00`);
    const end = new Date(`${selectedDate}T23:59:59.999`);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return { fromIso: undefined, toIso: undefined };
    }
    return { fromIso: start.toISOString(), toIso: end.toISOString() };
  }, [selectedDate]);

  const { locations, statistics, isLoading } = useLocations(selectedPetId, fromIso, toIso);

  const behaviorSummary = useMemo(() => {
    if (locations.length === 0) {
      return selectedDate ? 'ไม่พบข้อมูลพิกัดในวันที่เลือก' : 'ยังไม่มีประวัติการเดินทาง';
    }
    if (locations.some((l) => l.eventType === 'SOS_TRIGGERED')) {
      return 'มีสัญญาณฉุกเฉิน SOS ในช่วงเวลานี้';
    }
    if (locations.some((l) => l.eventType === 'LEFT_ZONE')) {
      return 'มีการออกนอกพื้นที่ปลอดภัยในช่วงเวลานี้';
    }
    if (statistics.totalDistanceKm > 0.1) {
      return `เคลื่อนไหวรวม ${statistics.totalDistanceKm} กม. อยู่ในเกณฑ์ปกติ`;
    }
    return 'พักผ่อน/เคลื่อนไหวระยะสั้นในพื้นที่ปลอดภัย';
  }, [locations, selectedDate, statistics.totalDistanceKm]);

  useEffect(() => {
    if (pets.length > 0 && !pets.some((pet) => pet.id === selectedPetId)) {
      setSelectedPetId(pets[0].id);
    }
  }, [pets, selectedPetId]);

  const selectedPet = pets.find((pet) => pet.id === selectedPetId) || pets[0];
  const events = useMemo(() => {
    const special = locations.filter((location) =>
      ['LEFT_ZONE', 'ENTERED_ZONE', 'STOPPED', 'AT_REST', 'LOW_BATTERY', 'SOS_TRIGGERED'].includes(location.eventType)
    );
    const source = special.length >= 2 ? special : locations.filter((_, index) => index % Math.max(1, Math.floor(locations.length / 6)) === 0);
    return source.slice(0, 8);
  }, [locations]);

  const formatTime = (timestamp: string) =>
    new Date(timestamp).toLocaleTimeString(locale === 'th' ? 'th-TH' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });

  // Touch handlers for pull-down to close or pull-up to expand
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartY(e.touches[0].clientY);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartY === null) return;
    const deltaY = e.changedTouches[0].clientY - touchStartY;
    if (deltaY > 35) {
      // Swiped down -> collapse
      if (sheetMode === 'expanded') setSheetMode('peek');
      else if (sheetMode === 'peek') setSheetMode('collapsed');
    } else if (deltaY < -35) {
      // Swiped up -> expand
      if (sheetMode === 'collapsed') setSheetMode('peek');
      else if (sheetMode === 'peek') setSheetMode('expanded');
    }
    setTouchStartY(null);
  };

  return (
    <div className="space-y-4">
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary-600">
            <Route className="h-4 w-4" aria-hidden="true" />
            เส้นทางเดินย้อนหลัง
          </p>
          <h1 className="page-title">{t('history.title')}</h1>
          <p className="page-subtitle">ตรวจสอบเส้นทางการเดิน จุดแวะพัก และระยะทางที่น้องวิ่งเล่นในแต่ละวัน</p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:w-[620px]">
          <label className="relative">
            <span className="sr-only">{t('history.selectPet')}</span>
            {selectedPet?.primaryPhotoUrl ? (
              <img src={selectedPet.primaryPhotoUrl} alt="" className="pointer-events-none absolute left-3 top-1/2 z-10 h-8 w-8 -translate-y-1/2 rounded-xl object-cover" />
            ) : (
              <PawPrint className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-primary-500" />
            )}
            <select
              value={selectedPetId}
              onChange={(event) => setSelectedPetId(event.target.value)}
              className="min-h-[48px] w-full appearance-none rounded-2xl border border-surface-200 bg-white py-3 pl-14 pr-10 text-sm font-bold text-surface-800 shadow-subtle outline-none focus:border-primary-400 focus:ring-4 focus:ring-primary-100"
            >
              {pets.map((pet) => <option key={pet.id} value={pet.id}>{pet.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-surface-400" />
          </label>
          <div className="flex gap-2">
            <label className="relative flex-1">
              <span className="sr-only">{t('history.selectDate')}</span>
              <CalendarDays className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-primary-600" />
              <input
                type="date"
                value={selectedDate}
                max={getLocalDateString()}
                onChange={(event) => setSelectedDate(event.target.value)}
                className="min-h-[48px] w-full rounded-2xl border border-surface-200 bg-white py-3 pl-11 pr-3 text-sm font-bold text-surface-800 shadow-subtle outline-none focus:border-primary-400 focus:ring-4 focus:ring-primary-100"
              />
            </label>
            <button
              type="button"
              onClick={() => setSelectedDate(selectedDate ? '' : getLocalDateString())}
              className="min-h-[48px] px-3.5 rounded-2xl border border-surface-200 bg-white text-xs font-bold text-surface-700 hover:bg-surface-50 shadow-subtle transition whitespace-nowrap"
              title={selectedDate ? 'แสดงทุกวัน' : 'กรองเฉพาะวันนี้'}
            >
              {selectedDate ? 'ทั้งหมด' : 'วันนี้'}
            </button>
          </div>
        </div>
      </section>

      <section className="relative min-h-[680px] overflow-hidden rounded-3xl border border-surface-200 bg-surface-100 shadow-card lg:h-[calc(100dvh-190px)] lg:min-h-[720px]" aria-busy={isLoading}>
        <HistoryMap locations={locations} safeZones={selectedPet?.safeZones} className="absolute inset-0 h-full w-full rounded-none border-0 shadow-none" />

        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-24 bg-gradient-to-b from-surface-950/10 to-transparent" />

        {/* Mobile Top Bar */}
        <div className="absolute left-3 top-3 z-20 flex max-w-[calc(100%-24px)] gap-2 lg:hidden">
          <span className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/70 bg-white/95 px-3 text-sm font-bold text-surface-800 shadow-dropdown backdrop-blur-md">
            {selectedPet?.primaryPhotoUrl ? (
              <img src={selectedPet.primaryPhotoUrl} alt="" className="h-7 w-7 rounded-lg object-cover" />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary-50 text-primary-700">
                <PawPrint className="h-4 w-4" />
              </span>
            )}
            <span className="max-w-28 truncate">{selectedPet?.name || 'สัตว์เลี้ยง'}</span>
          </span>
          <button
            type="button"
            onClick={() => setSheetMode((prev) => (prev === 'expanded' ? 'peek' : 'expanded'))}
            className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/70 bg-white/95 text-surface-700 shadow-dropdown active:scale-95 transition"
            aria-label="เปิดดูสถิติและกิจกรรมทั้งหมด"
            title="ขยาย/ย่อแผงกิจกรรม"
          >
            <SlidersHorizontal className="h-5 w-5" />
          </button>
        </div>

        {/* Desktop Map Legend */}
        <Card className="absolute bottom-[210px] left-4 z-20 hidden w-48 rounded-2xl bg-white/95 p-3 shadow-dropdown backdrop-blur-md lg:block">
          <p className="mb-2 text-xs font-bold text-surface-400">สัญลักษณ์บนแผนที่</p>
          <div className="space-y-2 text-xs font-semibold text-surface-700">
            <p className="flex items-center gap-2"><span className="h-0.5 w-6 rounded-full bg-primary-600" /> เส้นทางเดิน</p>
            <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-success-500" /> จุดเริ่มต้น</p>
            <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-primary-600" /> ตำแหน่งล่าสุด</p>
            <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full border-2 border-dashed border-success-500 bg-success-50" /> เขตปลอดภัย (บ้าน)</p>
          </div>
        </Card>

        {/* Desktop Event Timeline Toggle Button (When Closed) */}
        {!desktopPanelOpen && (
          <button
            type="button"
            onClick={() => setDesktopPanelOpen(true)}
            className="absolute top-4 right-4 z-20 hidden lg:flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/95 border border-surface-200 shadow-dropdown font-bold text-xs text-surface-800 hover:bg-white transition-all backdrop-blur-md"
          >
            <Footprints className="h-4 w-4 text-primary-600" />
            <span>แสดง {events.length} กิจกรรม</span>
            <ChevronDown className="h-4 w-4 text-surface-400" />
          </button>
        )}

        {/* Desktop Event Timeline Aside Panel */}
        {desktopPanelOpen && (
          <aside className="absolute bottom-4 right-4 top-4 z-20 hidden w-[330px] overflow-hidden rounded-3xl border border-white/70 bg-white/95 shadow-modal backdrop-blur-xl lg:flex lg:flex-col transition-all">
            <div className="flex items-center justify-between border-b border-surface-100 p-5">
              <div>
                <p className="text-xs font-semibold text-surface-400">บันทึกกิจกรรมประจำวัน</p>
                <h2 className="mt-1 text-lg font-extrabold text-surface-950">{events.length} รายการ</h2>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-xl bg-primary-50 p-2 text-primary-700"><Footprints className="h-5 w-5" /></span>
                <button
                  type="button"
                  onClick={() => setDesktopPanelOpen(false)}
                  className="p-1.5 rounded-xl text-surface-400 hover:text-surface-700 hover:bg-surface-100 transition-colors"
                  title="ย่อแถบเหตุการณ์"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="custom-scrollbar flex-1 overflow-y-auto p-5">
              <div className="relative space-y-5 pl-7 before:absolute before:bottom-2 before:left-[9px] before:top-2 before:w-px before:bg-surface-200">
                {events.map((event) => {
                  const presentation = getEventPresentation(event);
                  const EventIcon = presentation.Icon;
                  const color = presentation.tone === 'danger' ? 'text-danger-600 bg-danger-50' : presentation.tone === 'success' ? 'text-success-600 bg-success-50' : presentation.tone === 'secondary' ? 'text-secondary-600 bg-secondary-50' : 'text-primary-600 bg-primary-50';
                  return (
                    <article key={event.id} className="relative">
                      <span className={`absolute -left-7 top-0 inline-flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-white ${color}`}>
                        <EventIcon className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <p className="text-xs font-bold text-primary-600">{formatTime(event.timestamp)}</p>
                      <h3 className="mt-0.5 text-sm font-extrabold text-surface-900">{presentation.label}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-surface-500">{event.note || `แบตเตอรี่ ${event.batteryLevel}% · ความเร็ว ${event.speed || 0} km/h`}</p>
                    </article>
                  );
                })}
              </div>
            </div>
          </aside>
        )}

        {/* Desktop Bottom Summary Bar */}
        <div
          className={cn(
            'absolute bottom-4 left-4 z-20 hidden rounded-3xl border border-white/70 bg-white/95 p-4 shadow-dropdown backdrop-blur-xl lg:block transition-all duration-300',
            desktopPanelOpen ? 'right-[362px]' : 'right-4'
          )}
        >
          <div className="grid grid-cols-4 divide-x divide-surface-200">
            {[
              { label: t('history.totalDistance'), value: `${statistics.totalDistanceKm} กม.`, Icon: Navigation, color: 'text-primary-600' },
              { label: t('history.duration'), value: `${statistics.durationMinutes} นาที`, Icon: Clock3, color: 'text-danger-600' },
              { label: t('history.batteryUsed'), value: `${statistics.batteryConsumedPercent}%`, Icon: Battery, color: 'text-success-600' },
              { label: 'สรุปพฤติกรรม', value: behaviorSummary, Icon: Lightbulb, color: 'text-secondary-600' },
            ].map((item) => (
              <div key={item.label} className="flex min-w-0 items-center gap-3 px-4 first:pl-0 last:pr-0">
                <item.Icon className={`h-5 w-5 flex-shrink-0 ${item.color}`} />
                <div className="min-w-0">
                  <p className="text-xs text-surface-500">{item.label}</p>
                  <p className="truncate text-sm font-extrabold text-surface-900">{item.value}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ============================================================ */}
        {/* MOBILE BOTTOM SHEET (CAN BE SLID DOWN TO COLLAPSE/MINIMIZE)  */}
        {/* ============================================================ */}
        <div
          className={cn(
            'absolute inset-x-0 bottom-0 z-30 rounded-t-[28px] border-t border-surface-200/90 bg-white shadow-modal transition-all duration-300 ease-out lg:hidden flex flex-col overflow-hidden',
            sheetMode === 'collapsed' && 'h-[56px]',
            sheetMode === 'peek' && 'h-[360px] max-h-[58%]',
            sheetMode === 'expanded' && 'h-[85%] max-h-[85%]'
          )}
        >
          {/* Header & Drag Handle (Click or Pull down to close, Pull up to expand) */}
          <div
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              if (sheetMode === 'collapsed') setSheetMode('peek');
              else if (sheetMode === 'peek') setSheetMode('collapsed');
            }}
            className="relative flex min-h-[56px] flex-shrink-0 w-full items-center justify-between px-4 cursor-pointer select-none border-b border-surface-100/80 bg-white"
          >
            {/* Grab handle indicator bar */}
            <div className="absolute left-1/2 top-2 -translate-x-1/2">
              <span className="block h-1.5 w-14 rounded-full bg-surface-300" />
            </div>

            {/* Left side button / summary */}
            {sheetMode === 'collapsed' ? (
              <div className="flex items-center gap-2 pt-1 text-xs font-bold text-surface-800">
                <Navigation className="h-4 w-4 text-primary-600 flex-shrink-0" />
                <span className="truncate">{statistics.totalDistanceKm} km · {events.length} เหตุการณ์</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSheetMode('collapsed')}
                className="flex items-center gap-1 pt-1 text-xs font-bold text-surface-600 hover:text-surface-900 bg-surface-100 hover:bg-surface-200 px-3 py-1.5 rounded-xl transition-colors"
                aria-label="เลื่อนลงเพื่อปิดหน้าต่าง"
              >
                <ChevronDown className="h-4 w-4 text-surface-600" />
                <span>เลื่อนลงปิด</span>
              </button>
            )}

            {/* Right side action button */}
            {sheetMode === 'collapsed' ? (
              <button
                type="button"
                onClick={() => setSheetMode('peek')}
                className="flex items-center gap-1 pt-1 px-3 py-1.5 rounded-full text-xs font-bold bg-primary-50 text-primary-700 border border-primary-200 hover:bg-primary-100 transition-colors shadow-sm"
                aria-label="เปิดดูสถิติและเหตุการณ์"
              >
                <span>ดูสถิติ</span>
                <ChevronUp className="h-4 w-4" />
              </button>
            ) : sheetMode === 'peek' ? (
              <button
                type="button"
                onClick={() => setSheetMode('expanded')}
                className="flex items-center gap-1 pt-1 text-xs font-bold text-primary-700 bg-primary-50 hover:bg-primary-100 px-3 py-1.5 rounded-xl transition-colors"
                aria-label="ขยายดูเหตุการณ์ทั้งหมด"
              >
                <span>ขยายเต็ม</span>
                <ChevronUp className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSheetMode('peek')}
                className="flex items-center gap-1 pt-1 text-xs font-bold text-surface-600 hover:text-surface-900 bg-surface-100 hover:bg-surface-200 px-3 py-1.5 rounded-xl transition-colors"
                aria-label="ย่อลง"
              >
                <span>ย่อลง</span>
                <ChevronDown className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Sheet Body (Stats & Events) */}
          {sheetMode !== 'collapsed' && (
            <div className="min-h-0 flex-1 overflow-hidden flex flex-col bg-white">
              {/* 3 Core Stats Row */}
              <div className="grid grid-cols-3 divide-x divide-surface-200 px-4 py-3 bg-surface-50 flex-shrink-0">
                <div className="px-2 text-center">
                  <Navigation className="mx-auto h-5 w-5 text-primary-600" />
                  <p className="mt-1 text-xs text-surface-500">ระยะทางรวม</p>
                  <p className="font-extrabold text-surface-900">{statistics.totalDistanceKm} กม.</p>
                </div>
                <div className="px-2 text-center">
                  <Clock3 className="mx-auto h-5 w-5 text-danger-600" />
                  <p className="mt-1 text-xs text-surface-500">เวลาเดินทาง</p>
                  <p className="font-extrabold text-surface-900">{statistics.durationMinutes} นาที</p>
                </div>
                <div className="px-2 text-center">
                  <Battery className="mx-auto h-5 w-5 text-success-600" />
                  <p className="mt-1 text-xs text-surface-500">ใช้แบตเตอรี่</p>
                  <p className="font-extrabold text-surface-900">{statistics.batteryConsumedPercent}%</p>
                </div>
              </div>

              {/* Scrollable Events List (shows ALL events cleanly in both peek and expanded modes) */}
              <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-surface-100 px-5 py-4 bg-white">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-extrabold text-surface-950">กิจกรรมสำคัญ</h2>
                  <span className="text-xs font-semibold text-surface-500">{events.length} รายการ</span>
                </div>
                <div className="space-y-3 pb-8">
                  {events.map((event) => {
                    const presentation = getEventPresentation(event);
                    const EventIcon = presentation.Icon;
                    const color = presentation.tone === 'danger' ? 'bg-danger-50 text-danger-600' : presentation.tone === 'success' ? 'bg-success-50 text-success-600' : 'bg-primary-50 text-primary-600';
                    return (
                      <article key={event.id} className="flex min-h-[60px] items-center gap-3 rounded-2xl border border-surface-200/80 p-3 bg-surface-50/40">
                        <span className={`rounded-xl p-2 flex-shrink-0 ${color}`}><EventIcon className="h-4 w-4" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-extrabold text-surface-900">{presentation.label}</p>
                          <p className="text-xs text-surface-500 leading-snug">{event.note || `แบตเตอรี่ ${event.batteryLevel}%`}</p>
                        </div>
                        <time className="text-xs font-bold text-primary-600 flex-shrink-0">{formatTime(event.timestamp)}</time>
                      </article>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
