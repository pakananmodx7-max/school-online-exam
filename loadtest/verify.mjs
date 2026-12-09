// Data integrity after a run: what is in the database must be exactly what the
// simulated students sent, and the automatic score must match the key.
//
//   node loadtest/verify.mjs <students>      e.g. node loadtest/verify.mjs 500
//
// Exit code 1 when anything differs.
import { writeFileSync } from "node:fs";
import { finalChoice, loadState, studentCode } from "./lib.mjs";
import { connect } from "./sql.mjs";

const expectedStudents = Number(process.argv[2]);
const state = loadState();
if (!expectedStudents || !state.exam) {
  console.error("usage: node loadtest/verify.mjs <students> (after a run)");
  process.exit(2);
}
const examId = state.exam.id;
if (!/^[0-9a-f-]{36}$/.test(examId)) throw new Error("bad exam id");

const db = await connect();
const [{ result }] = await db.query(`
  select jsonb_build_object(
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'points', i.points, 'correct', k.correct_option_id,
                                                  'options', (select jsonb_agg(o ->> 'id') from jsonb_array_elements(i.content -> 'options') o)))
                from public.exam_items i join public.exam_item_keys k on k.exam_item_id = i.id
               where i.exam_version_id = (select approved_version_id from public.exams where id = '${examId}')),
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object(
                    'code', p.student_code, 'status', a.status, 'reason', a.submit_reason, 'auto_score', a.auto_score,
                    'answers', (select coalesce(jsonb_object_agg(x.exam_item_id, x.selected_option_id), '{}'::jsonb)
                                  from public.attempt_answers x where x.attempt_id = a.id),
                    'points', (select coalesce(sum(x.auto_points), 0) from public.attempt_answers x where x.attempt_id = a.id))), '[]'::jsonb)
                   from public.attempts a join public.profiles p on p.id = a.student_id
                  where a.exam_id = '${examId}'),
    'duplicate_attempts', (select count(*) from (select student_id from public.attempts where exam_id = '${examId}'
                                                  group by student_id having count(*) > 1) d),
    'events', (select coalesce(jsonb_object_agg(t.type, t.n), '{}'::jsonb)
                 from (select ev.type, count(*) n from public.attempt_events ev
                         join public.attempts a on a.id = ev.attempt_id where a.exam_id = '${examId}' group by ev.type) t)
  ) as result`);
await db.end();

const items = result.items || [];
const byCode = new Map(result.attempts.map((a) => [a.code, a]));
const problems = [];
const note = (text) => problems.length < 50 && problems.push(text);
let wrongAnswers = 0, wrongScores = 0, notSubmitted = 0, missing = 0;

for (let n = 1; n <= expectedStudents; n++) {
  const code = studentCode(n);
  const attempt = byCode.get(code);
  if (!attempt) { missing++; note(`${code}: no attempt`); continue; }
  if (attempt.status !== "submitted" || attempt.reason !== "student") {
    notSubmitted++; note(`${code}: status ${attempt.status}/${attempt.reason}`);
  }
  let expectedScore = 0;
  for (const item of items) {
    const want = finalChoice(code, item.id, item.options);
    if (attempt.answers[item.id] !== want) { wrongAnswers++; note(`${code}: item ${item.id} has ${attempt.answers[item.id]}, sent ${want}`); }
    if (want === item.correct) expectedScore += Number(item.points);
  }
  if (Number(attempt.auto_score) !== expectedScore || Number(attempt.points) !== expectedScore) {
    wrongScores++; note(`${code}: auto_score ${attempt.auto_score} (answers sum ${attempt.points}), expected ${expectedScore}`);
  }
}
const extra = result.attempts.filter((a) => Number(a.code.slice(2)) > expectedStudents).length;

const summary = {
  exam_id: examId, students_expected: expectedStudents, attempts_found: result.attempts.length, items: items.length,
  missing_attempts: missing, not_submitted_by_student: notSubmitted, wrong_or_lost_answers: wrongAnswers, wrong_scores: wrongScores,
  duplicate_attempts: Number(result.duplicate_attempts), unexpected_attempts: extra, events: result.events,
  ok: missing + notSubmitted + wrongAnswers + wrongScores + Number(result.duplicate_attempts) + extra === 0 && items.length > 0,
  problems,
};
console.log(JSON.stringify(summary, null, 2));
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);
