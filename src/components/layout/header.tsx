'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { useLanguage } from '@/contexts/language-context';
import { usePets } from '@/hooks/use-pets';
import { api } from '@/lib/api-client';
import { Avatar } from '@/components/ui/avatar';
import {
  Bell,
  Globe,
  Check,
  User,
  Shield,
  LogOut,
  PawPrint,
} from 'lucide-react';
import { cn, formatTimeAgo } from '@/lib/utils';
import type { Alert } from '@/types';

export const Header = React.memo(function Header() {
  const { user, logout } = useAuth();
  const { locale, setLocale, t } = useLanguage();
  const { pets, isLoading: petsLoading } = usePets();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [showAlertMenu, setShowAlertMenu] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const headerRef = useRef<HTMLElement>(null);

  // Derive device status directly from shared PetsContext (eliminates duplicate /api/pets polling!)
  const { onlineDevicesCount, totalDevicesCount } = useMemo(() => {
    if (petsLoading && pets.length === 0) {
      return { onlineDevicesCount: null as number | null, totalDevicesCount: 0 };
    }
    const withDevice = pets.filter((p) => Boolean(p.device));
    return {
      onlineDevicesCount: withDevice.filter((p) => Boolean(p.device?.isOnline)).length,
      totalDevicesCount: withDevice.length,
    };
  }, [pets, petsLoading]);

  useEffect(() => {
    if (!user) {
      setAlerts([]);
      return;
    }

    let active = true;
    let controller: AbortController | null = null;

    const refreshAlerts = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const res = await api.getAlerts(controller.signal);
        if (!active || controller.signal.aborted) return;
        if (res.success && Array.isArray(res.data)) {
          setAlerts(res.data as Alert[]);
        }
      } catch {
        // Ignore transient network errors
      }
    };

    void refreshAlerts();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshAlerts();
    }, 20_000);

    const handleVisibility = () => {
      if (!document.hidden) void refreshAlerts();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user]);

  useEffect(() => {
    if (!showUserMenu && !showLangMenu && !showAlertMenu) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
        setShowLangMenu(false);
        setShowAlertMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowUserMenu(false);
        setShowLangMenu(false);
        setShowAlertMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showUserMenu, showLangMenu, showAlertMenu]);

  const unreadAlertsCount = alerts.filter((a) => !a.isRead).length;

  const markAllAsRead = async () => {
    setAlerts((prev) => prev.map((a) => ({ ...a, isRead: true })));
    try {
      await api.markAllAlertsRead();
    } catch {
      // Ignore network error
    }
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-sticky h-16 bg-white border-b border-neutral-200/80 px-4 sm:px-6 flex items-center justify-between select-none"
    >
      {/* Left: Mobile Brand / Title */}
      <div className="flex items-center gap-3">
        <Link href="/dashboard" className="flex items-center gap-2.5 lg:hidden">
          <div className="w-8 h-8 rounded-full bg-[#181a20] text-white flex items-center justify-center flex-shrink-0">
            <PawPrint className="w-4 h-4 fill-current" />
          </div>
          <span className="text-lg font-bold tracking-tight text-neutral-900">
            Paws&amp;Co.
          </span>
        </Link>

        {/* System Status Badge */}
        <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-100 border border-neutral-200/80 text-xs font-medium text-neutral-700">
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              onlineDevicesCount === null
                ? 'bg-neutral-400'
                : onlineDevicesCount > 0
                  ? 'bg-emerald-500 ring-2 ring-emerald-200'
                  : 'bg-amber-500 ring-2 ring-amber-200'
            )}
          />
          <span>
            {onlineDevicesCount === null
              ? locale === 'th'
                ? 'กำลังตรวจสถานะบอร์ด...'
                : 'Checking collar status...'
              : onlineDevicesCount > 0
                ? locale === 'th'
                  ? `บอร์ดออนไลน์ (${onlineDevicesCount}/${totalDevicesCount})`
                  : `Collar Online (${onlineDevicesCount}/${totalDevicesCount})`
                : totalDevicesCount > 0
                  ? locale === 'th'
                    ? 'บอร์ดออฟไลน์ (รอสัญญาณ)'
                    : 'Collar Offline'
                  : locale === 'th'
                    ? 'ยังไม่ได้จับคู่บอร์ด'
                    : 'No Collar Paired'}
          </span>
        </div>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Language Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowLangMenu(!showLangMenu);
              setShowAlertMenu(false);
              setShowUserMenu(false);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200/80 hover:bg-neutral-50 text-neutral-700 text-xs font-semibold touch-target transition-colors"
            aria-label="Change Language"
            aria-expanded={showLangMenu}
            aria-haspopup="menu"
          >
            <Globe className="w-3.5 h-3.5 text-neutral-500" />
            <span className="uppercase">{locale}</span>
          </button>

          {showLangMenu && (
            <div className="absolute right-0 mt-2 w-36 rounded-2xl bg-white p-1.5 shadow-[0_4px_20px_rgba(0,0,0,0.08)] border border-neutral-200 z-dropdown animate-scale-in">
              <button
                type="button"
                onClick={() => {
                  setLocale('th');
                  setShowLangMenu(false);
                }}
                className={cn(
                  'w-full flex items-center justify-between px-3 py-2 text-xs rounded-xl transition-colors',
                  locale === 'th' ? 'bg-[#181a20] text-white font-semibold' : 'text-neutral-700 hover:bg-neutral-100'
                )}
              >
                <span className="inline-flex items-center gap-2">
                  <span className="w-5 text-[10px] font-bold text-neutral-400">TH</span>
                  ภาษาไทย
                </span>
                {locale === 'th' && <Check className="w-3.5 h-3.5 text-white" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocale('en');
                  setShowLangMenu(false);
                }}
                className={cn(
                  'w-full flex items-center justify-between px-3 py-2 text-xs rounded-xl transition-colors',
                  locale === 'en' ? 'bg-[#181a20] text-white font-semibold' : 'text-neutral-700 hover:bg-neutral-100'
                )}
              >
                <span className="inline-flex items-center gap-2">
                  <span className="w-5 text-[10px] font-bold text-neutral-400">EN</span>
                  English
                </span>
                {locale === 'en' && <Check className="w-3.5 h-3.5 text-white" />}
              </button>
            </div>
          )}
        </div>

        {/* Notifications Bell */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowAlertMenu(!showAlertMenu);
              setShowLangMenu(false);
              setShowUserMenu(false);
            }}
            className="relative p-2 text-neutral-600 hover:text-neutral-900 rounded-full hover:bg-neutral-100 transition-colors touch-target flex items-center justify-center"
            aria-label="Notifications"
            aria-expanded={showAlertMenu}
            aria-haspopup="menu"
          >
            <Bell className="w-4 h-4" />
            {unreadAlertsCount > 0 && (
              <span className="absolute top-1 right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-red-600 text-[9px] font-bold text-white ring-2 ring-white">
                {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
              </span>
            )}
          </button>

          {showAlertMenu && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-white shadow-[0_8px_30px_rgba(0,0,0,0.12)] border border-neutral-200 z-dropdown animate-scale-in overflow-hidden">
              <div className="flex items-center justify-between p-4 border-b border-neutral-100 bg-neutral-50/70">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs sm:text-sm font-bold text-neutral-900">
                    {locale === 'th' ? 'การแจ้งเตือน' : 'Notifications'}
                  </h4>
                  {unreadAlertsCount > 0 && (
                    <span className="px-2 py-0.5 text-[10px] rounded-full bg-neutral-900 text-white font-semibold">
                      {unreadAlertsCount} {locale === 'th' ? 'ใหม่' : 'new'}
                    </span>
                  )}
                </div>
                {unreadAlertsCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="text-xs text-neutral-600 hover:text-black hover:underline font-medium"
                  >
                    {locale === 'th' ? 'อ่านทั้งหมด' : 'Mark all read'}
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100 custom-scrollbar">
                {alerts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-neutral-400">
                    {locale === 'th' ? 'ไม่มีการแจ้งเตือน' : 'No notifications'}
                  </div>
                ) : (
                  alerts.map((alt) => (
                    <div
                      key={alt.id}
                      className={cn(
                        'p-3.5 hover:bg-neutral-50 transition-colors flex items-start gap-3 text-left',
                        !alt.isRead && 'bg-neutral-50/50'
                      )}
                    >
                      <Avatar
                        src={alt.petAvatarUrl}
                        name={alt.petName}
                        size="sm"
                        type="pet"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-semibold text-neutral-900 truncate">
                            {alt.title}
                          </p>
                          <span className="text-[10px] text-neutral-400 whitespace-nowrap">
                            {formatTimeAgo(alt.timestamp, locale)}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-600 mt-0.5 leading-snug">
                          {alt.message}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Avatar Menu */}
        {user && (
          <div className="relative hidden min-[360px]:block">
            <button
              type="button"
              onClick={() => {
                setShowUserMenu(!showUserMenu);
                setShowLangMenu(false);
                setShowAlertMenu(false);
              }}
              className="flex items-center gap-2 p-0.5 rounded-full hover:ring-2 hover:ring-neutral-300 transition-all touch-target"
              aria-label="User Account"
              aria-expanded={showUserMenu}
              aria-haspopup="menu"
            >
              <img
                src={
                  user.avatarUrl && !user.avatarUrl.includes('1535713875002')
                    ? user.avatarUrl
                    : '/images/default-avatar.svg'
                }
                alt={user.displayName}
                className="w-8 h-8 rounded-full object-cover border border-neutral-200"
              />
            </button>

            {showUserMenu && (
              <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white p-2 shadow-[0_8px_30px_rgba(0,0,0,0.12)] border border-neutral-200 z-dropdown animate-scale-in">
                <div className="px-3 py-2 border-b border-neutral-100">
                  <p className="text-sm font-bold text-neutral-900 truncate">
                    {user.displayName}
                  </p>
                  <p className="text-xs text-neutral-500 truncate">{user.email}</p>
                  <span className="inline-block mt-1.5 px-2 py-0.5 text-[10px] font-bold rounded-full bg-neutral-100 text-neutral-800 border border-neutral-200">
                    {user.role}
                  </span>
                </div>

                <div className="py-1">
                  <Link
                    href="/settings"
                    onClick={() => setShowUserMenu(false)}
                    className="flex items-center gap-2.5 px-3 py-2 text-xs text-neutral-700 hover:bg-neutral-50 rounded-xl transition-colors"
                  >
                    <User className="w-4 h-4 text-neutral-400" />
                    <span>{t('settings.title')}</span>
                  </Link>
                  {user.role === 'ADMIN' && (
                    <Link
                      href="/admin"
                      onClick={() => setShowUserMenu(false)}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs text-neutral-700 hover:bg-neutral-50 rounded-xl transition-colors"
                    >
                      <Shield className="w-4 h-4 text-neutral-700" />
                      <span>{t('admin.title')}</span>
                    </Link>
                  )}
                </div>

                <div className="pt-1 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => {
                      setShowUserMenu(false);
                      void logout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-red-600 hover:bg-red-50 rounded-xl transition-colors font-medium"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t('nav.logout')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
});
