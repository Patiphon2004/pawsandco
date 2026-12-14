import 'server-only';
import { PrismaClient } from '@prisma/client';

const DEFAULT_LOCAL_PLACEHOLDER =
  'postgresql://pawsandco:pawsandco@localhost:5432/pawsandco?schema=public';

export function isPostgresConfigured(): boolean {
  const mode = process.env.STORAGE_BACKEND?.trim().toLowerCase();
  if (mode === 'local') return false;

  const url = process.env.DATABASE_URL?.trim() || '';
  if (!url.startsWith('postgres://') && !url.startsWith('postgresql://')) {
    return false;
  }

  if (mode === 'postgres') return true;

  // Auto-enable PostgreSQL on Vercel or whenever a real remote/custom DATABASE_URL is configured.
  // Keep local JSON fallback when DATABASE_URL is still the unconfigured .env.example placeholder.
  return Boolean(process.env.VERCEL) || url !== DEFAULT_LOCAL_PLACEHOLDER;
}

const globalForPrisma = globalThis as typeof globalThis & {
  __pawsPrisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.__pawsPrisma) {
    globalForPrisma.__pawsPrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return globalForPrisma.__pawsPrisma;
}
