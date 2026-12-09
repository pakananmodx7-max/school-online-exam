import { z } from "zod";
import { uuid } from "./schemas";

export const startSchema = z.object({
  /** Result of the readiness check, stored with the "started" event. Informational only. */
  device: z.record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean(), z.null()])).optional(),
});

export const syncSchema = z.object({
  session_id: uuid,
  answers: z
    .array(
      z.object({
        item_id: uuid,
        option_id: uuid.nullish(),
        text: z.string().max(20000).nullish(),
        seq: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      }),
    )
    .max(400)
    .default([]),
});

export const violationSchema = z.object({
  session_id: uuid,
  type: z.enum(["tab_hidden", "window_blur", "fullscreen_exit"]),
  client_event_id: uuid,
});

export const unlockSchema = z.object({ session_id: uuid, code: z.string() });
export const submitSchema = z.object({ session_id: uuid, idempotency_key: uuid });

const reason = z.string().trim().min(3).max(1000);
export const reasonSchema = z.object({ reason });
export const extendSchema = z.object({ minutes: z.number().int().min(1).max(180), reason });
export const staffSchema = z.object({
  staff: z.array(z.object({ teacher_id: uuid, duty: z.enum(["proctor", "grader"]) })).max(100),
});
