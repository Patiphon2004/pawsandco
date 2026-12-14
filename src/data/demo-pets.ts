import { Pet } from '@/types';
import { DEMO_DEVICES } from './demo-devices';
import { DEMO_SAFE_ZONES } from './demo-zones';
import { DEMO_VACCINATIONS } from './demo-vaccinations';

export const DEMO_PETS: Pet[] = [
  {
    id: 'pet_piggy_01',
    userId: 'usr_demo_01',
    name: 'พิกกี้',
    species: 'DOG',
    breed: 'สุนัขเลี้ยง (เชื่อมต่อบอร์ดจริง)',
    age: 2,
    gender: 'MALE',
    weight: 12.0,
    coatColor: 'สีน้ำตาลอ่อน',
    healthNotes: 'เชื่อมต่อปลอกคอ LILYGO T-SIM7080G-S3 (GPS ดาวเทียม + Bluetooth BLE)',
    primaryPhotoUrl: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?auto=format&fit=crop&w=800&q=80',
    photos: [
      {
        id: 'photo_piggy_01',
        petId: 'pet_piggy_01',
        url: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?auto=format&fit=crop&w=800&q=80',
        isPrimary: true,
        caption: 'พิกกี้',
        createdAt: '2026-11-26T09:00:00.000Z',
      },
      {
        id: 'photo_piggy_02',
        petId: 'pet_piggy_01',
        url: 'https://images.unsplash.com/photo-1587300003388-59208cc962cb?auto=format&fit=crop&w=800&q=80',
        isPrimary: false,
        caption: 'พิกกี้ ใส่ปลอกคอ Paws&Co.',
        createdAt: '2026-11-26T09:00:00.000Z',
      },
    ],
    batterySaver: false,
    proAlerts: true,
    deviceId: 'dev_lilygo_01',
    device: DEMO_DEVICES[0],
    qrCodeId: 'QR-PIGGY-8842',
    safeZones: DEMO_SAFE_ZONES.filter((z) => z.petId === 'pet_piggy_01'),
    vaccinations: DEMO_VACCINATIONS.filter((v) => v.petId === 'pet_piggy_01'),
    latestLocation: undefined,
    publicProfile: {
      id: 'pub_piggy_01',
      petId: 'pet_piggy_01',
      qrCodeId: 'QR-PIGGY-8842',
      displayName: 'พิกกี้',
      species: 'DOG',
      breed: 'สุนัขเลี้ยง',
      photoUrl: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?auto=format&fit=crop&w=800&q=80',
      secondaryPhotos: [
        'https://images.unsplash.com/photo-1587300003388-59208cc962cb?auto=format&fit=crop&w=800&q=80',
      ],
      contactPhone: '081-234-5678',
      contactEmail: 'owner@pawsandco.com',
      allowDirectCall: true,
      allowFoundReport: true,
      customMessage: 'น้องชื่อพิกกี้ หากพบเห็นรบกวนติดต่อเจ้าของได้ทันทีครับ',
      isLost: false,
    },
    isLost: false,
    createdAt: '2026-11-26T09:00:00.000Z',
    updatedAt: '2026-11-26T09:00:00.000Z',
  },
];
