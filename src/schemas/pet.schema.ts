import { z } from 'zod';

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_IMAGE_URL_LENGTH = 1_500_000;

export function isSafeImageUrl(val: string): boolean {
  if (!val || val.length > MAX_IMAGE_URL_LENGTH) return false;
  // Block HTML/attribute breakout characters and control characters
  if (/["'<>\\\r\n\t]/.test(val)) return false;

  if (SAFE_DATA_IMAGE_REGEX.test(val)) return true;
  if (val.startsWith('/') && !val.startsWith('//')) return true;

  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const photoUrlSchema = z
  .string()
  .min(1, 'ต้องมีรูปภาพ')
  .refine(isSafeImageUrl, 'รูปภาพต้องเป็นไฟล์รูปภาพที่ถูกต้องหรือ URL (http/https)');

export const createPetSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'กรุณาระบุชื่อสัตว์เลี้ยง (Pet name is required)')
    .max(50, 'ชื่อยาวเกินไป (Max 50 characters)'),
  species: z.enum(['DOG', 'CAT', 'OTHER'], {
    errorMap: () => ({ message: 'กรุณาเลือกประเภทสัตว์เลี้ยง' }),
  }),
  breed: z
    .string()
    .trim()
    .min(1, 'กรุณาระบุสายพันธุ์ (Breed is required)')
    .max(50, 'สายพันธุ์ยาวเกินไป'),
  age: z
    .number({ invalid_type_error: 'กรุณาระบุอายุเป็นตัวเลข' })
    .min(0, 'อายุต้องไม่ต่ำกว่า 0 ปี')
    .max(30, 'อายุต้องไม่เกิน 30 ปี'),
  gender: z.enum(['MALE', 'FEMALE', 'UNKNOWN'], {
    errorMap: () => ({ message: 'กรุณาเลือกเพศ' }),
  }),
  weight: z
    .number({ invalid_type_error: 'กรุณาระบุน้ำหนักเป็นตัวเลข' })
    .min(0.1, 'น้ำหนักต้องมากกว่า 0.1 กก.')
    .max(150, 'น้ำหนักต้องไม่เกิน 150 กก.'),
  coatColor: z.string().trim().max(50).optional(),
  healthNotes: z.string().max(1000, 'บันทึกสุขภาพยาวเกินไป').optional(),
  primaryPhotoUrl: photoUrlSchema,
  photoUrls: z
    .array(photoUrlSchema)
    .min(2, 'ต้องมีรูปภาพอย่างน้อย 2 รูป (Minimum 2 photos required)')
    .max(5, 'มีรูปภาพได้สูงสุด 5 รูป (Maximum 5 photos allowed)'),
  deviceId: z.string().trim().max(64).optional(),
  batterySaver: z.boolean().default(false),
  proAlerts: z.boolean().default(true),
});

export const createPetApiSchema = z.object({
  name: z.string().trim().min(1, 'กรุณาระบุชื่อสัตว์เลี้ยง').max(50),
  species: z.enum(['DOG', 'CAT', 'OTHER']).default('DOG'),
  breed: z.string().trim().min(1, 'กรุณาระบุสายพันธุ์').max(50),
  age: z.coerce.number().finite().min(0).max(30).default(1),
  gender: z.enum(['MALE', 'FEMALE', 'UNKNOWN']).default('MALE'),
  weight: z.coerce.number().finite().min(0.1).max(150).default(10),
  coatColor: z.string().trim().max(50).optional(),
  healthNotes: z.string().max(1000).optional(),
  primaryPhotoUrl: photoUrlSchema.optional(),
  photoUrls: z.array(photoUrlSchema).max(5).optional(),
  deviceId: z.string().trim().max(64).optional().nullable(),
  batterySaver: z.boolean().optional().default(false),
  proAlerts: z.boolean().optional().default(true),
  initialSafeZone: z
    .object({
      name: z.string().trim().min(1).max(80),
      radius: z.coerce.number().finite().min(50).max(5000).default(300),
      latitude: z.coerce.number().finite().min(-90).max(90).optional(),
      longitude: z.coerce.number().finite().min(-180).max(180).optional(),
    })
    .optional(),
});

export const vaccinationSchema = z.object({
  id: z.string().max(80).optional(),
  petId: z.string().max(80).optional(),
  vaccineName: z.string().trim().min(1, 'กรุณาระบุชื่อวัคซีน').max(100),
  administeredDate: z.string().min(1, 'กรุณาระบุวันที่ฉีด'),
  nextDueDate: z.string().optional().nullable(),
  veterinarian: z.string().max(100).optional().nullable(),
  clinicName: z.string().max(120).optional().nullable(),
  batchNumber: z.string().max(60).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

export const safeZoneSchema = z.object({
  id: z.string().max(80).optional(),
  petId: z.string().max(80).optional(),
  name: z.string().trim().min(1, 'กรุณาระบุชื่อพื้นที่ปลอดภัย').max(80),
  latitude: z.coerce.number().finite().min(-90).max(90),
  longitude: z.coerce.number().finite().min(-180).max(180),
  radius: z.coerce.number().finite().min(50, 'รัศมีขั้นต่ำ 50 เมตร').max(5000, 'รัศมีสูงสุด 5,000 เมตร'),
  isActive: z.boolean().default(true),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

const petPhotoItemSchema = z.object({
  id: z.string().max(80).optional(),
  petId: z.string().max(80).optional(),
  url: photoUrlSchema,
  isPrimary: z.boolean().optional().default(false),
  caption: z.string().max(120).optional().nullable(),
  createdAt: z.string().optional(),
});

const publicProfileUpdateSchema = z.object({
  id: z.string().max(80).optional(),
  petId: z.string().max(80).optional(),
  qrCodeId: z.string().max(80).optional(),
  displayName: z.string().trim().min(1).max(60),
  species: z.enum(['DOG', 'CAT', 'OTHER']),
  breed: z.string().trim().min(1).max(60),
  photoUrl: photoUrlSchema.or(z.literal('')),
  secondaryPhotos: z.array(photoUrlSchema).max(5).optional().default([]),
  contactPhone: z.string().trim().max(30),
  contactEmail: z.string().trim().max(100).optional().nullable(),
  allowDirectCall: z.boolean(),
  allowFoundReport: z.boolean(),
  specialNeeds: z.string().max(500).optional().nullable(),
  rewardNote: z.string().max(300).optional().nullable(),
  customMessage: z.string().max(500).optional().nullable(),
  isLost: z.boolean(),
});

export const updatePetSchema = createPetSchema.partial();

export const updatePetApiSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  species: z.enum(['DOG', 'CAT', 'OTHER']).optional(),
  breed: z.string().trim().min(1).max(50).optional(),
  age: z.coerce.number().finite().min(0).max(30).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'UNKNOWN']).optional(),
  weight: z.coerce.number().finite().min(0.1).max(150).optional(),
  coatColor: z.string().trim().max(50).optional().nullable(),
  healthNotes: z.string().max(1000).optional().nullable(),
  primaryPhotoUrl: photoUrlSchema.or(z.literal('')).optional(),
  photos: z.array(petPhotoItemSchema).max(5).optional(),
  batterySaver: z.boolean().optional(),
  proAlerts: z.boolean().optional(),
  isLost: z.boolean().optional(),
  deviceId: z.string().trim().max(64).optional().nullable(),
  safeZones: z.array(safeZoneSchema).max(20).optional(),
  vaccinations: z.array(vaccinationSchema).max(50).optional(),
  publicProfile: publicProfileUpdateSchema.optional(),
});

export type CreatePetInput = z.infer<typeof createPetSchema>;
export type UpdatePetInput = z.infer<typeof updatePetSchema>;
export type VaccinationInput = z.infer<typeof vaccinationSchema>;
export type SafeZoneInput = z.infer<typeof safeZoneSchema>;
