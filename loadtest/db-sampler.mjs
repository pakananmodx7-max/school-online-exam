// Samples the database while a run is in progress: connections by state,
// waiting locks, the longest running statement. One JSON line per sample.
//
//   node loadtest/db-sampler.mjs > loadtest/results/db-500.jsonl     (stop with Ctrl-C)
//
// CPU and memory of a hosted database come from Supabase's metrics endpoint
// or the dashboard; see loadtest/README.md.
import { connect } from "./sql.mjs";

const every = Number(process.env.SAMPLE_SECONDS || 5) * 1000;
const db = await connect();
let stop = false;
process.on("SIGINT", () => (stop = true));
process.on("SIGTERM", () => (stop = true));

while (!stop) {
  const started = Date.now();
  try {
    const [row] = await db.query(`
      select now() as at,
             (select setting::int from pg_settings where name = 'max_connections') as max_connections,
             (select count(*) from pg_stat_activity where backend_type = 'client backend') as connections,
             (select count(*) from pg_stat_activity where backend_type = 'client backend' and state = 'active') as active,
             (select count(*) from pg_stat_activity where backend_type = 'client backend' and state like 'idle in transaction%') as idle_in_tx,
             (select count(*) from pg_stat_activity where wait_event_type = 'Lock') as waiting_on_lock,
             (select coalesce(max(extract(epoch from now() - query_start)), 0)::numeric(10,2) from pg_stat_activity
               where backend_type = 'client backend' and state = 'active' and pid <> pg_backend_pid()) as longest_active_seconds,
             (select xact_commit + xact_rollback from pg_stat_database where datname = current_database()) as transactions,
             (select deadlocks from pg_stat_database where datname = current_database()) as deadlocks`);
    console.log(JSON.stringify({ ...row, sample_ms: Date.now() - started }));
  } catch (e) {
    console.log(JSON.stringify({ at: new Date().toISOString(), error: String(e.message).slice(0, 200) }));
  }
  await new Promise((r) => setTimeout(r, Math.max(0, every - (Date.now() - started))));
}
await db.end();
