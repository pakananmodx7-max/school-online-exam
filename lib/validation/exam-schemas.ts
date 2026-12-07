import { z } from "zod";
import { UNREADABLE_MARKS } from "@/lib/questions/parse";
import { uuid } from "./schemas";

const readable = (value: string) => !UNREADABLE_MARKS.some((mark) => value.includes(mark));
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine(readable, "Remove the marker for content that could not be imported");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(readable, "Remove the marker for content that could not be imported")
    .nullish()
    .transform((v) => v || null);

const questionBody = z
  .object({
    type: z.enum(["mcq", "essay"]),
    stem: text(10000),
    points: z.number().positive().max(100),
    difficulty: z.number().int().min(1).max(5).nullish(),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
    options: z.array(z.object({ body: text(2000), is_correct: z.boolean() })).max(6).default([]),
    model_answer: optionalText(10000),
    rubric: optionalText(10000),
  })
  .superRefine((q, ctx) => {
    if (q.type === "mcq") {
      if (q.options.length < 2) ctx.addIssue({ code: "custom", path: ["options"], message: "QUESTION_OPTION_COUNT" });
      if (q.options.filter((o) => o.is_correct).length !== 1) {
        ctx.addIssue({ code: "custom", path: ["options"], message: "QUESTION_ANSWER_COUNT" });
      }
    } else if (q.options.length > 0) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "QUESTION_ESSAY_HAS_OPTIONS" });
    }
  });

export const questionSchema = questionBody.and(z.object({ subject_id: uuid }));

export const listQuestionsQuery = z.object({
  subject_id: uuid.optional(),
  type: z.enum(["mcq", "essay"]).optional(),
  q: z.string().trim().max(100).optional(),
  mine: z.enum(["1"]).optional(),
  archived: z.enum(["1"]).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(30),
});

export const IMPORT_TEXT_MAX = 400_000;
export const importParseSchema = z.object({ text: z.string().max(IMPORT_TEXT_MAX) });

export const importCommitSchema = z.object({
  subject_id: uuid,
  /** Optional: append the imported questions to this exam's paper. */
  exam_id: uuid.optional(),
  questions: z.array(questionBody).min(1).max(200),
});

const isoDate = z.string().datetime({ offset: true });

export const examSchema = z.object({
  subject_id: uuid,
  title: z.string().trim().min(1).max(200),
  instructions: z.string().trim().max(5000).nullish(),
  opens_at: isoDate.nullish(),
  closes_at: isoDate.nullish(),
  duration_minutes: z.number().int().min(1).max(600).nullish(),
  shuffle_questions: z.boolean().default(true),
  shuffle_options: z.boolean().default(true),
  result_visibility: z.enum(["total", "per_item"]).default("total"),
  results_release_at: isoDate.nullish(),
});

export const examQuestionsSchema = z.object({
  items: z.array(z.object({ question_id: uuid, points: z.number().positive().max(100).optional() })).max(300),
});

export const examClassroomsSchema = z.object({ classroom_ids: z.array(uuid).max(100) });

export const reviewSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), note: z.string().trim().max(2000).optional() }),
  z.object({ decision: z.literal("return"), note: z.string().trim().min(3).max(2000) }),
]);

export const policySchema = z.object({
  max_unlocks: z.number().int().min(0).max(3),
  unlock_code_ttl_seconds: z.number().int().min(60).max(900),
  unlock_issuers: z.enum(["exam_staff", "admin_only"]),
  require_fullscreen: z.boolean(),
  heartbeat_gap_action: z.enum(["flag", "lock"]),
  heartbeat_gap_seconds: z.number().int().min(30).max(600),
});

export const listExamsQuery = z.object({
  status: z.enum(["draft", "pending_approval", "returned", "approved", "closed", "archived"]).optional(),
  mine: z.enum(["1"]).optional(),
});
