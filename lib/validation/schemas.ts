import { z } from "zod";
import { STUDENT_CODE_RE } from "@/lib/auth/identifier";

export const uuid = z.string().uuid();

export const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
  turnstile_token: z.string().max(4096).optional(),
});

// bcrypt (used by Supabase Auth) reads at most 72 bytes.
export const newPassword = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "Password is too long");

export const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(200),
  new_password: newPassword,
});

const fullName = z.string().trim().min(1).max(200);
export const studentCode = z.string().trim().regex(STUDENT_CODE_RE, "รหัสนักเรียนต้องเป็นตัวอักษรอังกฤษหรือตัวเลข 3-20 ตัว");

export const createUserSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("student"),
    full_name: fullName,
    student_code: studentCode,
    classroom_id: uuid.optional(),
  }),
  z.object({
    role: z.enum(["teacher", "academic_admin"]),
    full_name: fullName,
    email: z.string().trim().toLowerCase().email().max(254),
  }),
]);

export const updateUserSchema = z
  .object({
    full_name: fullName.optional(),
    is_active: z.boolean().optional(),
    role: z.enum(["teacher", "academic_admin"]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const listUsersQuery = z.object({
  role: z.enum(["academic_admin", "teacher", "student"]).optional(),
  q: z.string().trim().max(100).optional(),
  classroom_id: uuid.optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

export const classroomSchema = z.object({
  name: z.string().trim().min(1).max(50),
  grade_level: z.string().trim().min(1).max(20),
  academic_year: z.number().int().min(2000).max(2700),
});

export const classroomStudentsSchema = z.object({
  add: z.array(uuid).max(500).default([]),
  remove: z.array(uuid).max(500).default([]),
});

export const subjectSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{1,20}$/, "1-20 letters, digits, - or _"),
  name: z.string().trim().min(1).max(200),
  is_active: z.boolean().optional(),
});

export const rosterRowSchema = z.object({
  student_code: studentCode,
  full_name: fullName,
  classroom: z.string().trim().min(1).max(50),
  grade_level: z.string().trim().min(1).max(20),
  /** Seat number in the classroom (เลขที่). Optional; unique within a classroom. */
  seat_no: z.number().int().min(1).max(999).nullish(),
});
export type RosterRow = z.infer<typeof rosterRowSchema>;

export const ROSTER_COMMIT_MAX_ROWS = 50;
export const rosterCommitSchema = z.object({
  academic_year: z.number().int().min(2000).max(2700),
  rows: z.array(rosterRowSchema).min(1).max(ROSTER_COMMIT_MAX_ROWS),
});
