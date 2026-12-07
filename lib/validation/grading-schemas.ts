import { z } from "zod";
import { uuid } from "./schemas";

export const gradeSchema = z.object({
  /** null keeps the comment without deciding the score yet. */
  points: z.number().min(0).max(100).multipleOf(0.01).nullable(),
  feedback: z.string().trim().max(2000).nullish(),
  /** Needed when a score is changed after results are visible to students. */
  reason: z.string().trim().max(1000).nullish(),
});

export const publicationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("release"), visibility: z.enum(["total", "per_item"]).optional() }),
  z.object({ action: z.literal("hide"), visibility: z.enum(["total", "per_item"]).optional() }),
  z.object({ action: z.literal("schedule"), release_at: z.string().datetime({ offset: true }), visibility: z.enum(["total", "per_item"]).optional() }),
]);

export const deviceCheckSchema = z.object({
  exam_id: uuid.nullish(),
  fullscreen_ok: z.boolean(),
  visibility_ok: z.boolean(),
  storage_ok: z.boolean(),
  connection_ok: z.boolean(),
  latency_ms: z.number().int().min(0).max(600000).nullish(),
  clock_skew_seconds: z.number().int().min(-100000000).max(100000000).nullish(),
  screen: z.string().regex(/^\d{2,5}x\d{2,5}$/).nullish(),
  touch_points: z.number().int().min(0).max(100).nullish(),
});
