'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { User } from '@/types';
import { api } from '@/lib/api-client';
import { clearLocationsCache } from '@/hooks/use-locations';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (
    identifier: string,
    pass: string,
    rememberMe?: boolean
  ) => Promise<{ success: boolean; error?: string }>;
  register: (data: {
    displayName: string;
    username?: string;
    email?: string;
    password: string;
    phoneNumber?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  loginAsDemoAccount: (type?: 'user' | 'admin') => Promise<{ success: boolean; error?: string }>;
  updateProfile: (updates: Partial<User>) => Promise<{ success: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function sanitizeAvatar(user: User): User {
  if (!user.avatarUrl || user.avatarUrl.includes('1535713875002')) {
    return { ...user, avatarUrl: '/images/default-avatar.svg' };
  }
  return user;
}

function safeRemoveStoredUser() {
  try {
    localStorage.removeItem('paws_user');
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const controller = new AbortController();

    const checkSession = async () => {
      try {
        // Hydrate strictly from the real HTTP-only cookie session on the server
        const res = await api.getMe(controller.signal);
        if (controller.signal.aborted) return;

        if (res.success && res.data?.user) {
          setUser(sanitizeAvatar(res.data.user));
        } else {
          setUser(null);
          safeRemoveStoredUser();
        }
      } catch {
        if (!controller.signal.aborted) {
          setUser(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    void checkSession();
    return () => controller.abort();
  }, []);

  const login = useCallback(
    async (
      identifier: string,
      pass: string,
      rememberMe = false
    ): Promise<{ success: boolean; error?: string }> => {
      setIsLoading(true);
      try {
        const res = await api.login({ identifier, email: identifier, password: pass, rememberMe });
        if (res.success && res.data?.user) {
          clearLocationsCache();
          setUser(sanitizeAvatar(res.data.user));
          return { success: true };
        }
        return { success: false, error: res.error || 'เข้าสู่ระบบไม่สำเร็จ (Login failed)' };
      } catch (err: any) {
        return { success: false, error: err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ' };
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const register = useCallback(
    async (data: {
      displayName: string;
      username?: string;
      email?: string;
      password: string;
      phoneNumber?: string;
    }): Promise<{ success: boolean; error?: string }> => {
      setIsLoading(true);
      try {
        const res = await api.signup(data);
        if (res.success && res.data?.user) {
          clearLocationsCache();
          setUser(sanitizeAvatar(res.data.user));
          return { success: true };
        }
        return { success: false, error: res.error || 'ลงทะเบียนไม่สำเร็จ (Registration failed)' };
      } catch (err: any) {
        return { success: false, error: err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ' };
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const logout = useCallback(async () => {
    setIsLoading(true);
    try {
      await api.logout();
    } finally {
      clearLocationsCache();
      setUser(null);
      safeRemoveStoredUser();
      setIsLoading(false);
      if (typeof window !== 'undefined') {
        window.location.href = '/auth';
      }
    }
  }, []);

  const loginAsDemoAccount = useCallback(
    async (type: 'user' | 'admin' = 'user'): Promise<{ success: boolean; error?: string }> => {
      const credentials =
        type === 'admin'
          ? { identifier: 'admin@pawsandco.com', pass: 'admin1234' }
          : { identifier: 'demo@pawsandco.com', pass: 'demo1234' };
      return login(credentials.identifier, credentials.pass, true);
    },
    [login]
  );

  const updateProfile = useCallback(
    async (updates: Partial<User>): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = await api.updateUser(updates);
        if (!res.success || !res.data) {
          return { success: false, error: res.error || 'อัปเดตโปรไฟล์ไม่สำเร็จ' };
        }
        setUser(sanitizeAvatar(res.data));
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'อัปเดตโปรไฟล์ไม่สำเร็จ' };
      }
    },
    []
  );

  const contextValue = useMemo(
    () => ({
      user,
      isLoading,
      isAuthenticated: !!user,
      login,
      register,
      logout,
      loginAsDemoAccount,
      updateProfile,
    }),
    [user, isLoading, login, register, logout, loginAsDemoAccount, updateProfile]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
