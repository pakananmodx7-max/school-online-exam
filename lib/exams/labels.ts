import type { ExamStatus, QuestionType, VersionStatus } from "./types";

type Tone = "neutral" | "info" | "success" | "pending" | "danger";

export const EXAM_STATUS: Record<ExamStatus, { label: string; tone: Tone }> = {
  draft: { label: "ฉบับร่าง", tone: "neutral" },
  pending_approval: { label: "รออนุมัติ", tone: "pending" },
  returned: { label: "ส่งกลับให้แก้ไข", tone: "danger" },
  approved: { label: "อนุมัติแล้ว", tone: "success" },
  closed: { label: "ปิดการสอบแล้ว", tone: "neutral" },
  cancelled: { label: "ยกเลิกการสอบ", tone: "danger" },
  archived: { label: "เก็บเข้าคลัง", tone: "neutral" },
};

export const VERSION_STATUS: Record<VersionStatus, { label: string; tone: Tone }> = {
  pending: { label: "รออนุมัติ", tone: "pending" },
  approved: { label: "อนุมัติแล้ว", tone: "success" },
  returned: { label: "ส่งกลับให้แก้ไข", tone: "danger" },
  withdrawn: { label: "ถอนเพื่อแก้ไข", tone: "neutral" },
  superseded: { label: "ถูกแทนที่", tone: "neutral" },
};

export const QUESTION_TYPE: Record<QuestionType, string> = { mcq: "ปรนัย", essay: "อัตนัย" };

/** Thai text for the reason codes the server sends in `error.details.reason`. */
export const REASONS_TH: Record<string, string> = {
  GRADE_ITEM_INVALID: "ข้อนี้ไม่ใช่ข้อสอบอัตนัยของการสอบนี้",
  GRADE_NO_ANSWER: "นักเรียนไม่ได้ตอบข้อนี้ จึงไม่ต้องให้คะแนน",
  GRADE_POINTS_INVALID: "คะแนนต้องไม่ติดลบ ไม่เกินคะแนนเต็มของข้อ และมีทศนิยมไม่เกิน 2 ตำแหน่ง",
  GRADE_FEEDBACK_TOO_LONG: "ความคิดเห็นยาวเกินไป (ไม่เกิน 2,000 ตัวอักษร)",
  ATTEMPT_NOT_SUBMITTED: "ตรวจได้เฉพาะข้อสอบที่ส่งแล้ว",
  EXAM_NOT_PUBLISHABLE: "ประกาศผลได้เฉพาะข้อสอบที่อนุมัติหรือปิดการสอบแล้ว",
  EXAM_NOT_APPROVED: "ข้อสอบนี้ยังไม่ได้รับอนุมัติ",
  RESULT_EXAM_STILL_OPEN: "ยังประกาศผลไม่ได้ เพราะการสอบยังไม่สิ้นสุดหรือยังมีนักเรียนกำลังสอบอยู่ ให้ปิดการสอบก่อน หรือตั้งเวลาประกาศผล",
  RESULT_ACTION_INVALID: "คำสั่งประกาศผลไม่ถูกต้อง",
  RESULT_VISIBILITY_INVALID: "รูปแบบการแสดงผลคะแนนไม่ถูกต้อง",
  RESULT_RELEASE_TIME_INVALID: "เวลาประกาศผลต้องเป็นเวลาในอนาคต และไม่เร็วกว่าเวลาปิดสอบ",
  DEVICE_CHECK_INVALID: "ข้อมูลผลตรวจอุปกรณ์ไม่ถูกต้อง",
  DEVICE_INFO_TOO_LARGE: "ข้อมูลอุปกรณ์มีขนาดใหญ่เกินไป",
  QUESTION_TYPE_INVALID: "ประเภทข้อสอบไม่ถูกต้อง",
  QUESTION_STEM_EMPTY: "ยังไม่ได้กรอกโจทย์",
  QUESTION_STEM_TOO_LONG: "โจทย์ยาวเกินไป",
  QUESTION_POINTS_INVALID: "คะแนนต้องมากกว่า 0 และไม่เกิน 100",
  SUBJECT_NOT_FOUND: "ไม่พบรายวิชาที่เลือก หรือรายวิชาถูกปิดใช้งาน",
  QUESTION_OPTION_COUNT: "ข้อสอบปรนัยต้องมีตัวเลือก 2–6 ข้อ",
  QUESTION_OPTION_EMPTY: "มีตัวเลือกที่ยังไม่ได้กรอกข้อความ",
  QUESTION_ANSWER_COUNT: "ข้อสอบปรนัยต้องมีเฉลยที่ถูกต้อง 1 ข้อ",
  QUESTION_ESSAY_HAS_OPTIONS: "ข้อสอบอัตนัยต้องไม่มีตัวเลือก",
  QUESTION_ARCHIVED: "ข้อสอบนี้ถูกเก็บเข้าคลังแล้ว แก้ไขไม่ได้",
  IMPORT_SIZE: "นำเข้าได้ครั้งละ 1–200 ข้อ",
  IMPORT_FILE_REQUIRED: "กรุณาเลือกไฟล์",
  IMPORT_FILE_TOO_LARGE: "ไฟล์ใหญ่เกิน 5 MB",
  IMPORT_DOC_NOT_SUPPORTED: "ไฟล์ .doc รุ่นเก่าอ่านไม่ได้ กรุณาเปิดใน Word แล้วบันทึกเป็น .docx",
  IMPORT_FILE_TYPE: "รองรับเฉพาะไฟล์ Word (.docx)",
  IMPORT_FILE_UNREADABLE: "อ่านไฟล์นี้ไม่ได้ ไฟล์อาจเสียหายหรือไม่ใช่ไฟล์ Word",
  IMPORT_TEXT_TOO_LONG: "ข้อความยาวเกินไป กรุณาแบ่งนำเข้าเป็นหลายครั้ง",
  EXAM_TITLE_INVALID: "กรุณากรอกชื่อข้อสอบ (ไม่เกิน 200 ตัวอักษร)",
  EXAM_WINDOW_INVALID: "เวลาปิดสอบต้องอยู่หลังเวลาเปิดสอบ",
  EXAM_DURATION_INVALID: "เวลาทำข้อสอบต้องอยู่ระหว่าง 1–600 นาที",
  EXAM_RESULT_VISIBILITY_INVALID: "รูปแบบการแสดงผลคะแนนไม่ถูกต้อง",
  EXAM_NOT_EDITABLE: "ข้อสอบนี้ส่งขออนุมัติหรืออนุมัติแล้ว ต้องถอนกลับมาแก้ไขก่อน",
  EXAM_ITEM_COUNT: "ข้อสอบหนึ่งชุดมีได้ไม่เกิน 300 ข้อ",
  EXAM_ITEM_DUPLICATE: "มีข้อสอบข้อเดียวกันซ้ำในชุด",
  EXAM_ITEM_NOT_FOUND: "ไม่พบข้อสอบบางข้อในคลัง หรือข้อสอบถูกเก็บเข้าคลังแล้ว",
  EXAM_CLASSROOM_COUNT: "เลือกห้องเรียนได้ไม่เกิน 100 ห้อง",
  CLASSROOM_NOT_FOUND: "ไม่พบห้องเรียนที่เลือก",
  EXAM_NO_QUESTIONS: "ยังไม่มีข้อสอบในชุดนี้",
  EXAM_NO_CLASSROOMS: "ยังไม่ได้เลือกห้องเรียนที่จะสอบ",
  EXAM_SCHEDULE_MISSING: "ยังไม่ได้กำหนดเวลาเปิดสอบ เวลาปิดสอบ หรือเวลาทำข้อสอบ",
  EXAM_WINDOW_PAST: "เวลาปิดสอบผ่านไปแล้ว กรุณากำหนดเวลาใหม่",
  EXAM_DURATION_EXCEEDS_WINDOW: "เวลาทำข้อสอบยาวกว่าช่วงเวลาเปิด–ปิดสอบ",
  EXAM_HAS_ARCHIVED_QUESTION: "มีข้อสอบที่ถูกเก็บเข้าคลังอยู่ในชุดนี้ กรุณานำออกก่อน",
  EXAM_MISSING_ANSWER_KEY: "มีข้อสอบปรนัยที่ยังไม่มีเฉลย",
  REVIEW_DECISION_INVALID: "ผลการพิจารณาไม่ถูกต้อง",
  REVIEW_REASON_REQUIRED: "กรุณาระบุเหตุผลที่ส่งกลับ",
  REVIEW_NOTE_TOO_LONG: "หมายเหตุยาวเกินไป",
  EXAM_NOT_PENDING: "ข้อสอบนี้ไม่ได้อยู่ในสถานะรออนุมัติแล้ว กรุณาโหลดหน้าใหม่",
  EXAM_NOT_REOPENABLE: "ข้อสอบนี้ไม่ได้อยู่ในสถานะที่ถอนกลับมาแก้ไขได้",
  EXAM_HAS_ATTEMPTS: "มีนักเรียนเริ่มสอบแล้ว จึงแก้ไขหรือถอนข้อสอบฉบับนี้ไม่ได้",
  EXAM_VERSION_IN_USE: "ข้อสอบฉบับนี้ถูกใช้สอบแล้ว แก้ไขไม่ได้",
  EXAM_NOT_OPEN: "ข้อสอบนี้ไม่ได้เปิดสอบอยู่",
  EXAM_NOT_OPEN_YET: "ยังไม่ถึงเวลาเปิดสอบ",
  EXAM_WINDOW_ENDED: "หมดเวลาเข้าสอบแล้ว",
  EXAM_NOT_CANCELLABLE: "ข้อสอบนี้ไม่ได้อยู่ในสถานะที่ยกเลิกได้",
  EXAM_STAFF_INVALID: "รายชื่อครูผู้คุมสอบหรือผู้ตรวจไม่ถูกต้อง",
  ATTEMPT_NOT_LOCKED: "การสอบของนักเรียนคนนี้ไม่ได้ถูกล็อกอยู่",
  ATTEMPT_NOT_SUSPENDED: "การสอบของนักเรียนคนนี้ไม่ได้ถูกระงับอยู่",
  ATTEMPT_NOT_ACTIVE: "การสอบของนักเรียนคนนี้สิ้นสุดแล้ว",
  ATTEMPT_TIME_OVER: "เวลาสอบของนักเรียนคนนี้หมดแล้ว กรุณาเพิ่มเวลาก่อนคืนสถานะ",
  ATTEMPT_LOCKED: "ข้อสอบถูกล็อกอยู่",
  ATTEMPT_SUSPENDED: "การสอบถูกระงับ",
  ATTEMPT_SUBMITTED: "ส่งข้อสอบแล้ว",
  ATTEMPT_CANCELLED: "การสอบนี้ถูกยกเลิก",
  SESSION_REPLACED: "มีการเข้าสอบจากหน้าต่างหรืออุปกรณ์อื่น หน้านี้จึงใช้ต่อไม่ได้",
  UNLOCK_CODE_INVALID: "รหัสปลดล็อกไม่ถูกต้องหรือหมดอายุ",
  UNLOCK_LIMIT_REACHED: "ใช้สิทธิ์ปลดล็อกครบแล้ว",
  REASON_REQUIRED: "กรุณาระบุเหตุผล",
  REASON_TOO_LONG: "เหตุผลยาวเกินไป",
  EXTEND_MINUTES_INVALID: "เวลาที่เพิ่มต้องอยู่ระหว่าง 1–180 นาที",
  POLICY_MAX_UNLOCKS: "จำนวนครั้งปลดล็อกต้องอยู่ระหว่าง 0–3",
  POLICY_CODE_TTL: "อายุรหัสปลดล็อกต้องอยู่ระหว่าง 60–900 วินาที",
  POLICY_ISSUERS: "ผู้ออกรหัสปลดล็อกไม่ถูกต้อง",
  POLICY_GAP_ACTION: "การดำเนินการเมื่อขาดการเชื่อมต่อไม่ถูกต้อง",
  POLICY_GAP_SECONDS: "ระยะเวลาขาดการเชื่อมต่อต้องอยู่ระหว่าง 30–600 วินาที",
  POLICY_FULLSCREEN: "กรุณาระบุว่าบังคับเต็มจอหรือไม่",
};

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
/** "7 ธ.ค. 2569 09:00" in school (Bangkok) time; "—" when not set. */
export const formatDateTime = (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : "—");

/** ISO timestamp → value for <input type="datetime-local"> in Bangkok time, and back. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 16);
}
export function fromLocalInput(value: string): string | null {
  return value ? `${value}:00+07:00` : null;
}

export const ATTEMPT_STATUS: Record<string, { label: string; tone: Tone }> = {
  not_started: { label: "ยังไม่เข้าสอบ", tone: "neutral" },
  in_progress: { label: "กำลังสอบ", tone: "info" },
  locked: { label: "ถูกล็อก", tone: "pending" },
  suspended: { label: "ถูกระงับ", tone: "danger" },
  submitted: { label: "ส่งแล้ว", tone: "success" },
  cancelled: { label: "ยกเลิก", tone: "neutral" },
};

/** Plain descriptions of recorded events. They say what was observed, never that someone cheated. */
export const EVENT_TH: Record<string, string> = {
  started: "เริ่มทำข้อสอบ",
  resumed: "กลับเข้าสอบอีกครั้ง",
  page_reentry: "โหลดหน้าสอบใหม่ หรือปิดแล้วเปิดกลับเข้ามา",
  tab_hidden: "หน้าข้อสอบถูกซ่อน (สลับแท็บหรือย่อหน้าต่าง)",
  window_blur: "หน้าต่างข้อสอบไม่ได้ถูกใช้งานอยู่",
  fullscreen_exit: "ออกจากโหมดเต็มจอ",
  heartbeat_gap: "ขาดการเชื่อมต่อนานกว่ากำหนด",
  session_takeover: "มีการเข้าสอบจากหน้าต่างหรืออุปกรณ์อื่น",
  locked: "ระบบล็อกข้อสอบ",
  suspended: "ระบบระงับการสอบ",
  code_issued: "ครูออกรหัสปลดล็อก",
  unlock_failed: "กรอกรหัสปลดล็อกไม่ถูกต้อง",
  unlocked: "ปลดล็อกสำเร็จ",
  reinstated: "ฝ่ายวิชาการคืนสถานะการสอบ",
  time_extended: "ฝ่ายวิชาการเพิ่มเวลาสอบ",
  submitted: "ส่งข้อสอบ",
  cancelled: "การสอบถูกยกเลิก",
};

export const SUBMIT_REASON_TH: Record<string, string> = {
  student: "นักเรียนส่งเอง",
  timeout: "หมดเวลา ระบบส่งให้",
  exam_closed: "ครูปิดการสอบ",
  admin: "ฝ่ายวิชาการรับคำตอบ",
};
