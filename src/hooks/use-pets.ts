'use client';

import { usePetsContext } from '@/contexts/pets-context';

export function usePets() {
  return usePetsContext();
}
