import { z } from "zod";
import { uuid } from "./schemas";

export const auditQuerySchema = z.object({
  user: z.string().trim().min(1).max(100).optional(),
  /** A category ("auth") or one action ("auth.login"). */
  action: z.string().regex(/^[a-z_]{1,40}(\.[a-z_]{1,60})?$/).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const seatNumbersSchema = z.object({
  seats: z.array(z.object({ student_id: uuid, seat_no: z.number().int().min(1).max(999).nullable() })).min(1).max(2000),
});
