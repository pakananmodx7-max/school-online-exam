# 07 — UI/UX Design System

Goal: a teacher who is not comfortable with technology can use the system on first sight.
Direction: modern education platform; clean, minimal, professional.

## 1. Foundations

| Token | Value | Use |
|---|---|---|
| `brand-*` | blue | Primary buttons, links, current menu item, selected answer |
| `success-*` | green | Done, saved, active, submitted |
| `pending-*` | orange | Waiting: for grading, for approval, temporary password, locked exam |
| `danger-*` | red | Suspended, deactivated, destructive actions, errors |
| `canvas` / `surface` | light grey / white | Page background / cards, tables, forms |
| `ink` / `ink-muted` / `line` | slate 900 / 600 / 200 | Text / secondary text / borders |

Tokens are defined once in `app/globals.css`. Screens use token names only, so the palette can change
in one file.

- **Font**: Noto Sans Thai (variable, self-hosted, no request to a font CDN), falling back to Sarabun
  and system fonts. Line height 1.65 so Thai upper and lower marks never touch the next line.
- **Thai text never overflows**: long words may wrap anywhere; no fixed heights on text; only tables
  scroll sideways, inside their own frame.
- **Colour is never the only signal**: every status has a text label.
- **Touch targets**: 44 px for buttons and inputs, 36 px only for row actions in dense tables.
- **Focus** is always visible; all controls have real labels; dialogs trap focus and close on Esc.

## 2. Breakpoints

| Width | Layout |
|---|---|
| < 640 px (phone) | Single column; staff menu in a drawer; tables scroll inside their frame |
| 640–1023 px (tablet) | Two-column forms and tiles; staff menu still a drawer |
| ≥ 1024 px (desktop) | Fixed sidebar for staff; up to four tiles per row |

Students get a top bar instead of a sidebar: they have very few destinations, and the exam page
replaces the shell completely.

## 3. Components (`components/ui/`)

| Component | Purpose |
|---|---|
| `Button`, `LinkButton` | primary / secondary / danger / dangerOutline / ghost; `busy` shows a spinner and blocks double submits |
| `TextField`, `SelectField` | Label, control, hint and error wired together |
| `Badge` | Status label in the five tones |
| `PageHeader`, `Card`, `StatTile` | Page title with main action; grouped content; dashboard numbers |
| `LoadingState`, `EmptyState`, `ErrorState`, `Alert` | The four states every list and form must handle |
| `ConfirmDialog` | Required before delete, approve, close exam, suspend, reset password |
| `useToast` | Short success feedback after an action |
| `Icon` | Small inline icon set, no icon font |
| `StaffShell`, `StudentShell` (`components/shell/`) | Sidebar layout for staff, top-bar layout for students |

Rules for every screen:

1. One clear primary action, top right of the page header or at the end of the form.
2. Lists have search or filters, and Loading, Empty (saying what to do next), and Error (with retry).
3. After an action: a toast on success; on failure the message stays next to what failed.
4. A confirm dialog, in plain Thai that says what will happen, before anything irreversible.
5. Only data from the database is shown. No sample or placeholder data in any environment.

## 4. Screens

Status: **built** = implemented and covered by the responsive browser test; otherwise the day it is
planned for in the checklist. Menu entries appear only when their page exists.

### Academic Admin

| Screen | Status |
|---|---|
| Dashboard: user, classroom and subject counts, temporary-password and suspended accounts, recent activity | built |
| Users (search, role and classroom filters, create, edit, suspend, reset password) | built |
| Roster import from Excel (validate, then import) | built |
| Classrooms and members | built |
| Subjects | built |
| Dashboard additions: exams waiting for approval, upcoming approved exams | built |
| Exam approval queue and review page (frozen paper with answer key, approve, or return with a required reason; withdraw an approval) | built |
| Exam schedule (list of approved exams with not yet open / open / ended; no calendar view) | built |
| Unlock policy: school default and per exam | built |
| Exam control overview: exams open now, opening within 24 hours, or closed today, with counts, refreshed every 10 s | built |
| Exam control page per exam (shared with teachers): counts, student list refreshed every 5 s, event history, unlock codes, reinstate / add time / accept as submitted with a reason, close, emergency cancel | built |
| Score reports and export | Day 4 |
| Audit log viewer | Day 4 |

### Teacher

| Screen | Status |
|---|---|
| Dashboard (counts available today) | built |
| Dashboard: my exams by status, exams needing action, upcoming approved exams | built |
| Dashboard addition: essays waiting for grading | not built |
| My exams (status filter, search, return reason shown) | built |
| Question bank (search, filters, editor, archive / restore) | built |
| Create exam, step by step: 1 details → 2 questions → 3 check answer key → 4 classrooms and time → 5 review and submit for approval; version history; withdraw to edit | built |
| Add questions by pasting text or uploading a Word file; questions and choices are split automatically and shown for correction; pictures, equations and unplaced lines are reported | built |
| Answer-key check: every question listed with its marked answer; the teacher confirms before submitting; a question without a key cannot be saved at all | built |
| Exam control page: students with status badges, last seen and time left, event history, issue unlock code, assign proctors and graders, close the exam | built |
| Essay grading (`/teacher/exams/{id}/grading`): progress tiles, student list ordered by classroom and seat number with a status badge (ยังไม่ส่ง grey · รอตรวจ orange · ตรวจบางส่วน orange · ตรวจครบ green), per-student panel with the answer, model answer and rubric, score field with 0 / half / full shortcuts, comment, "save and grade the next student" | built |
| Result publication card on the grading page: what students see (total / per question), release now, schedule, hide; each behind a confirmation | built |
| Device readiness (`/teacher/exams/{id}/readiness`): tiles (all / ready / needs fix / not checked), search and classroom filter, browser, system, fullscreen and connection per student | built |
| Results per classroom with download | not built |

### Student

| Screen | Status |
|---|---|
| Login (large fields, show/hide password, one button) | built |
| Exam schedule from approved exams (today / upcoming / past, state from server time); with enter / return / submitted / suspended state | built |
| Readiness check before the exam: fullscreen, leave-detection, storage, connection, server clock; plain pass / fix-this results; the three rules | built |
| Exam page (see section 5), with lock, suspended, finished, cancelled and "opened on another device" screens | built |
| Submit confirmation: unanswered and flagged question numbers, confirm button | built |
| Device check (`/student/device-check`), usable any time before the exam; the result is saved for the teacher's readiness view | built |
| Result (`/student/exams/{id}/result`): large total, badge คะแนนสุดท้าย (green) or คะแนนชั่วคราว (orange) with the reason in words, multiple-choice and essay parts, per-question table with the teacher's comment when the exam allows it; "ยังไม่ประกาศผล" before release; never the answers | built |

## 5. Exam page

```
┌───────────────────────────────────────────────────────────────┐
│ วิชา · ชื่อการสอบ          ● บันทึกแล้ว 10:42     ⏱ 00:32:15 │  sticky top bar
├───────────────────────────────────────────────┬───────────────┤
│ ข้อ 12 จาก 40                        2 คะแนน │  1  2  3  4  5 │
│                                               │  6  7  8  9 10 │
│ คำถาม …                                       │ 11 [12] 13 …   │  question navigator
│                                               │               │  (bottom sheet on phones
│ ( ) ก.  …                                     │ ■ ตอบแล้ว     │   and small tablets)
│ (●) ข.  …        whole row is the target,     │ □ ยังไม่ตอบ   │
│ ( ) ค.  …        at least 48 px high          │ ⚑ ทำเครื่องหมาย│
│ ( ) ง.  …                                     │               │
│                                               │               │
│ [ ← ข้อก่อนหน้า ]            [ ข้อถัดไป → ]   │ [ ส่งข้อสอบ ] │
└───────────────────────────────────────────────┴───────────────┘
```

- **Timer**: always visible, large, tabular digits. Turns orange in the last 5 minutes and red in the
  last minute, each with a spoken announcement. The time comes from the server; at zero the page
  stops taking input and waits for the server to close the attempt.
- **Save status**, next to the timer, always one of: `กำลังบันทึก…` · `บันทึกแล้ว HH:MM` (green) ·
  `ออฟไลน์ คำตอบเก็บไว้ในเครื่องและจะส่งเมื่อกลับมาออนไลน์` (orange). Never silent.
- **Answer choices**: the whole row is clickable, minimum 48 px, selected state uses brand colour, a
  filled radio and a border, not colour alone.
- **Navigator**: numbered buttons showing answered / unanswered / flagged, with a legend.
- **One question per screen** by default, so nothing is missed by scrolling.
- The exam page has no menu and no links out; it is laid out on its own, outside the student shell.

## 6. Exam security UI

| Situation | What the student sees |
|---|---|
| Before starting | The rules in four short lines: stay on this page, stay in fullscreen, a teacher's code is needed after leaving, and do not refresh or close the page — it locks the exam at once (answers are kept). A note says that if the internet drops, wait instead of refreshing |
| Left the exam page | Full-screen lock panel: "ข้อสอบถูกล็อก เพราะมีการออกจากหน้าสอบ" · "คำตอบที่บันทึกไว้ยังอยู่ครบ" · "เวลาสอบยังเดินอยู่" with the timer still visible · "ปลดล็อกแล้ว X จาก 3 ครั้ง" · one large code field and one button · "ยกมือแจ้งครูคุมสอบเพื่อขอรหัส" |
| Wrong code | Message under the field with tries left; the field keeps focus |
| After the 2nd unlock | Orange notice: "เหลือการปลดล็อกอีก 1 ครั้ง" |
| After the 3rd unlock | Red notice that stays in the top bar: "ปลดล็อกครบ 3 ครั้งแล้ว หากออกจากหน้าสอบอีก การสอบจะถูกระงับ" |
| Suspended | Red panel: "การสอบถูกระงับ" · "คำตอบที่บันทึกไว้ยังอยู่ครบ" · "กรุณาติดต่อครูคุมสอบ" — no code field |
| Connection lost | Orange save status, not a lock: answers are kept on the device and sent on reconnect |
| Page refreshed or browser closed | Treated as leaving the page, by the server: the student returns to the lock panel with all answers kept, and it counts as one violation |
| Opened on another device | The new device shows the lock panel (entering again is leaving the page); the old one shows "การสอบนี้ถูกเปิดในอุปกรณ์อื่น" and stops |
| Exam cancelled by the school | Neutral panel saying the exam was cancelled and answers are kept |

The wording describes what happened ("มีการออกจากหน้าสอบ"), never an accusation. Events are evidence
for a person to judge, not a verdict.

Staff side: the monitor lists students with a status badge (กำลังสอบ blue · ถูกล็อก orange · ถูกระงับ
red · ส่งแล้ว green), unlocks used (x/3), and last seen. Opening a student shows the event timeline
with server times. Actions shown depend on role and policy: a proctor can issue an unlock code; only
the Academic Admin sees reinstate and add time, each behind a confirm dialog that requires a reason.

## 7. Changes to the plan caused by these requirements

| Requirement | Effect |
|---|---|
| Exams waiting for approval | New workflow: teacher submits → `pending_approval` → Academic Admin approves (publishes) or returns with a reason. Adds a status, two columns and three endpoints to the Day 2 exam work. |
| Paste text / upload Word, split automatically | Replaces spreadsheet import as the main way to add questions. Parser for numbered questions with ก–ง or A–D choices; a preview where the teacher fixes anything split wrongly. Word files are read for text only in this release: images inside a Word file are not imported. Spreadsheet import becomes optional and is the first thing cut if Day 2 runs over. |
| Essay grading by classroom and student list | Replaces the earlier default of grading question by question with names hidden. Names are visible in this layout. |
| Results "according to permission" | Each exam gets a setting for what students see after release: total score only, or score per question. Correct answers are not shown in this release. |

## 8. Testing

`tests/e2e/responsive.spec.ts` opens every built page for every role at 360, 768 and 1280 px and
checks that the heading renders, nothing scrolls sideways, and the menu and sign-out are reachable.
New screens are added to its page list when they are built.
