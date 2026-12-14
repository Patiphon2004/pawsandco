import { z } from 'zod';
import { isSafeImageUrl } from '@/schemas/pet.schema';

const safeAvatarSchema = z
  .string()
  .refine((val) => val === '' || isSafeImageUrl(val), 'URL รูปภาพไม่ถูกต้อง');

export const updateUserSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'ชื่อผู้ใช้ต้องมีอย่างน้อย 2 ตัวอักษร')
    .max(50, 'ชื่อผู้ใช้ต้องไม่เกิน 50 ตัวอักษร'),
  phoneNumber: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (!val) return true;
        const digits = val.replace(/\D/g, '');
        return digits.length >= 9 && digits.length <= 15;
      },
      { message: 'เบอร์โทรศัพท์ไม่ถูกต้อง' }
    )
    .optional()
    .or(z.literal('')),
  avatarUrl: safeAvatarSchema.optional(),
  preferredLanguage: z.enum(['th', 'en']).default('th'),
  emailNotifications: z.boolean().default(true),
  smsNotifications: z.boolean().default(false),
});

export const updateUserApiSchema = updateUserSchema.partial();

export const foundPetReportSchema = z.object({
  reporterName: z.string().trim().min(1, 'กรุณาระบุชื่อผู้พบ (Your name is required)').max(80),
  reporterPhone: z
    .string()
    .trim()
    .min(1, 'กรุณาระบุเบอร์โทรติดต่อ (Phone number is required)')
    .refine(
      (val) => {
        const digits = val.replace(/\D/g, '');
        return digits.length >= 9 && digits.length <= 15;
      },
      { message: 'เบอร์โทรศัพท์ไม่ถูกต้อง' }
    ),
  reporterEmail: z.string().trim().email('อีเมลไม่ถูกต้อง').optional().or(z.literal('')),
  locationDescription: z
    .string()
    .trim()
    .min(5, 'กรุณาระบุสถานที่พบสัตว์เลี้ยงอย่างชัดเจน (Please describe location where found)')
    .max(500),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  photoUrl: safeAvatarSchema.optional(),
  message: z.string().trim().max(500, 'ข้อความยาวเกินไป').optional(),
});

export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type FoundPetReportInput = z.infer<typeof foundPetReportSchema>;
