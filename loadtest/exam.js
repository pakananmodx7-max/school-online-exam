// k6 scenario: a whole class period, the way the student page talks to the server.
//
//   PHASE=exam     login -> exam list -> start -> load paper -> answer with autosave
//                  and heartbeats -> submit (the server grades on submit).
//                  Two teacher sessions watch the monitor screen meanwhile.
//   PHASE=results  login -> exam list -> view own result (after `seed.mjs finish`).
//
//   k6 run -e PHASE=exam -e VUS=500 loadtest/exam.js
//
// Options (all -e): VUS, EXAM_SECONDS (300), RAMP_SECONDS (30), HEARTBEAT_SECONDS (20),
// OUT (path of the JSON summary). Target and accounts come from loadtest/.data/state.json,
// written by seed.mjs, which refuses production hosts.
import http from "k6/http";
import exec from "k6/execution";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const state = JSON.parse(open("./.data/state.json"));
const APP = state.appUrl;
const PHASE = __ENV.PHASE || "exam";
const VUS = Number(__ENV.VUS || 10);
const EXAM_SECONDS = Number(__ENV.EXAM_SECONDS || 300);
const RAMP_SECONDS = Number(__ENV.RAMP_SECONDS || 30);
const HEARTBEAT_SECONDS = Number(__ENV.HEARTBEAT_SECONDS || 20);

if (VUS > state.students) throw new Error(`VUS=${VUS} but only ${state.students} students were seeded`);
if (!state.exam) throw new Error("no exam in state.json: run `node loadtest/seed.mjs exam`");

const trends = {};
for (const name of ["login", "exam_list", "start", "paper", "sync", "submit", "result", "monitor"]) {
  trends[name] = new Trend(`t_${name}`, true);
}
const flowFailed = new Counter("flow_failed"); // a student who could not finish the phase
const syncRefused = new Counter("sync_refused"); // the server answered but did not accept the save
const answersSent = new Counter("answers_sent");
const stepOk = new Rate("step_ok");

const total = RAMP_SECONDS + EXAM_SECONDS;
export const options = {
  scenarios:
    PHASE === "exam"
      ? {
          students: { executor: "per-vu-iterations", vus: VUS, iterations: 1, maxDuration: `${total + 180}s`, exec: "student" },
          proctors: { executor: "constant-vus", vus: 2, duration: `${total + 20}s`, exec: "proctor" },
        }
      : {
          results: { executor: "per-vu-iterations", vus: VUS, iterations: 1, maxDuration: `${RAMP_SECONDS + 180}s`, exec: "viewResult" },
        },
  summaryTrendStats: ["count", "avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    flow_failed: ["count==0"],
    sync_refused: ["count==0"],
    t_sync: ["p(95)<1000", "p(99)<3000"],
    t_submit: ["p(95)<2000"],
    t_login: ["p(95)<3000"],
    t_paper: ["p(95)<2000"],
    t_result: ["p(95)<2000"],
  },
  // Keep the session cookie between iterations (the proctors poll in a loop).
  noCookiesReset: true,
};

// ---- helpers ---------------------------------------------------------------
const json = { "content-type": "application/json", origin: APP };
const code = (n) => `lt${String(n).padStart(5, "0")}`;

function call(name, method, path, body, headers) {
  const params = { headers: Object.assign({}, method === "GET" ? {} : json, headers || {}), tags: { name }, timeout: "30s" };
  const res = http.request(method, APP + path, body === undefined ? null : JSON.stringify(body), params);
  trends[name].add(res.timings.duration);
  let data = null;
  try {
    data = res.json("data");
  } catch {
    // not JSON (gateway error page)
  }
  const good = res.status >= 200 && res.status < 300 && data !== null && data !== undefined;
  stepOk.add(good, { name });
  if (!good && exec.vu.idInTest <= 3) console.error(`${name} -> ${res.status} ${String(res.body).slice(0, 200)}`);
  return good ? data : null;
}

// Same as finalChoice() in lib.mjs; verify.mjs recomputes it to check the database.
function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
function finalChoice(studentCode, itemId, optionIds) {
  const sorted = optionIds.slice().sort();
  return sorted[fnv1a(`${studentCode}:${itemId}`) % sorted.length];
}

function uuid() {
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

function fail(step) {
  flowFailed.add(1, { step });
}

// ---- student ---------------------------------------------------------------
export function student() {
  // VU ids are shared with the proctor scenario; the iteration number is unique per student.
  const me = code(exec.scenario.iterationInTest + 1);
  sleep(Math.random() * RAMP_SECONDS); // a class does not click in the same instant

  if (!call("login", "POST", "/api/auth/login", { identifier: me, password: state.password })) return fail("login");
  const list = call("exam_list", "GET", "/api/student/exams");
  if (!list || !list.items.some((e) => e.id === state.exam.id)) return fail("exam_list");

  const started = call("start", "POST", `/api/student/exams/${state.exam.id}/attempt`, { device: { loadtest: true } });
  if (!started || !started.ok) return fail("start");
  const attempt = started.attempt_id;
  const session = started.session_id;

  const paper = call("paper", "GET", `/api/student/attempts/${attempt}`, undefined, { "x-exam-session": session });
  if (!paper || !paper.ok || !paper.items || paper.items.length === 0) return fail("paper");

  // Answer the paper spread over the period. One student in five changes an
  // answer: a first pick, then the final one, as two saves.
  const plan = [];
  for (const item of paper.items) {
    const options = item.options.map((o) => o.id);
    const final = finalChoice(me, item.id, options);
    if (fnv1a(`${me}|${item.id}`) % 5 === 0) plan.push({ item: item.id, option: options[fnv1a(item.id + me) % options.length] });
    plan.push({ item: item.id, option: final });
  }
  const gap = EXAM_SECONDS / (plan.length + 1);
  let seq = 0;
  let sinceSync = 0;
  let refused = false;

  const sync = (answers) => {
    const r = call("sync", "POST", `/api/student/attempts/${attempt}/sync`, { session_id: session, answers });
    sinceSync = 0;
    if (!r) return false;
    if (!r.ok || (answers.length > 0 && (r.accepted || []).length !== answers.length)) {
      syncRefused.add(1, { reason: r.reason || "not_accepted" });
      refused = true;
      return false;
    }
    answersSent.add(answers.length);
    return true;
  };

  for (const step of plan) {
    // Wait for the next answer, sending heartbeats when the gap is long.
    let wait = gap * (0.5 + Math.random());
    while (wait > 0) {
      const nap = Math.min(wait, HEARTBEAT_SECONDS - sinceSync);
      sleep(nap);
      wait -= nap;
      sinceSync += nap;
      if (sinceSync >= HEARTBEAT_SECONDS) sync([]);
    }
    seq += 1;
    let saved = sync([{ item_id: step.item, option_id: step.option, seq }]);
    // The page retries a save that did not get through; so does this.
    for (let retry = 0; !saved && !refused && retry < 3; retry++) {
      sleep(2 + retry * 3);
      saved = sync([{ item_id: step.item, option_id: step.option, seq }]);
    }
    if (!saved) return fail("sync");
  }

  const key = uuid();
  let done = null;
  for (let retry = 0; retry < 3 && !done; retry++) {
    done = call("submit", "POST", `/api/student/attempts/${attempt}/submit`, { session_id: session, idempotency_key: key });
    if (!done) sleep(2);
  }
  if (!done || !done.ok || done.status !== "submitted") return fail("submit");
  check(done, { "attempt submitted": (d) => d.status === "submitted" });
}

// ---- proctor ---------------------------------------------------------------
export function proctor() {
  if (exec.vu.iterationInScenario === 0) {
    if (!call("login", "POST", "/api/auth/login", { identifier: state.teacherEmail, password: state.password })) {
      sleep(5);
      return;
    }
  }
  call("monitor", "GET", `/api/teacher/exams/${state.exam.id}/monitor`);
  sleep(5);
}

// ---- results ---------------------------------------------------------------
export function viewResult() {
  const me = code(exec.scenario.iterationInTest + 1);
  sleep(Math.random() * RAMP_SECONDS);
  if (!call("login", "POST", "/api/auth/login", { identifier: me, password: state.password })) return fail("login");
  const list = call("exam_list", "GET", "/api/student/exams");
  const row = list && list.items.find((e) => e.id === state.exam.id);
  if (!row || !row.result_available) return fail("exam_list");
  const result = call("result", "GET", `/api/student/exams/${state.exam.id}/result`);
  if (!result || typeof result.score !== "number") return fail("result");
  // A result must never carry the key.
  const text = JSON.stringify(result);
  if (!check(text, { "no answer key in result": (t) => !/is_correct|correct_option|model_answer|rubric/.test(t) })) fail("key_leak");
}

export function handleSummary(data) {
  const m = data.metrics;
  const pick = (name) => (m[name] ? m[name].values : null);
  const out = {
    phase: PHASE,
    target: APP,
    vus: VUS,
    exam_seconds: EXAM_SECONDS,
    ramp_seconds: RAMP_SECONDS,
    finished_at: new Date().toISOString(),
    duration_ms: data.state.testRunDurationMs,
    http_reqs: pick("http_reqs"),
    http_req_failed: pick("http_req_failed"),
    http_req_duration: pick("http_req_duration"),
    endpoints: Object.fromEntries(Object.keys(trends).map((n) => [n, pick(`t_${n}`)])),
    flow_failed: pick("flow_failed") ? pick("flow_failed").count : 0,
    sync_refused: pick("sync_refused") ? pick("sync_refused").count : 0,
    answers_sent: pick("answers_sent") ? pick("answers_sent").count : 0,
    thresholds: Object.fromEntries(
      Object.keys(m).filter((k) => m[k].thresholds).map((k) => [k, Object.fromEntries(Object.entries(m[k].thresholds).map(([t, v]) => [t, v.ok]))]),
    ),
  };
  const line = (n) => {
    const v = out.endpoints[n];
    return v ? `${n.padEnd(10)} n=${String(v.count).padStart(6)} p50=${v.med.toFixed(0)} p95=${v["p(95)"].toFixed(0)} p99=${v["p(99)"].toFixed(0)} max=${v.max.toFixed(0)} ms` : null;
  };
  const text = [
    `${PHASE} phase, ${VUS} students -> ${APP}`,
    `requests ${out.http_reqs.count} (${out.http_reqs.rate.toFixed(1)}/s), failed ${(out.http_req_failed.rate * 100).toFixed(2)}%`,
    `students who could not finish: ${out.flow_failed}, saves refused: ${out.sync_refused}, answers sent: ${out.answers_sent}`,
    ...Object.keys(trends).map(line).filter(Boolean),
    `thresholds: ${JSON.stringify(out.thresholds)}`,
    "",
  ].join("\n");
  const files = { stdout: text };
  if (__ENV.OUT) files[__ENV.OUT] = JSON.stringify(out, null, 2);
  return files;
}
