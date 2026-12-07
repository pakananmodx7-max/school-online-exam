// Security test 14: fails if anything sent to browsers contains the
// service-role key or a reference to it. Run after `next build`.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const staticDir = path.join(root, ".next", "static");
if (!fs.existsSync(staticDir)) {
  console.error("No .next/static directory. Run `npm run build` first.");
  process.exit(2);
}

function envValue(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(root, ".env.local");
  if (!fs.existsSync(file)) return "";
  const match = new RegExp(`^${name}=(.*)$`, "m").exec(fs.readFileSync(file, "utf8"));
  return match ? match[1].trim() : "";
}

const needles = ["SUPABASE_SERVICE_ROLE_KEY", "service_role", "supabaseServiceRoleKey", "svc_bootstrap_admin", "sb_secret_"];
const key = envValue("SUPABASE_SERVICE_ROLE_KEY");
if (key) {
  needles.push(key);
  // A JWT-style key also leaks through its payload segment alone.
  const parts = key.split(".");
  if (parts.length === 3) needles.push(parts[1]);
}

const hits = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else {
      const text = fs.readFileSync(full, "latin1");
      for (const needle of needles) {
        if (text.includes(needle)) hits.push(`${path.relative(root, full)}: contains "${needle.slice(0, 24)}"`);
      }
    }
  }
})(staticDir);

if (hits.length > 0) {
  console.error("Secret material found in the client bundle:\n" + hits.join("\n"));
  process.exit(1);
}
console.log(`Client bundle clean (${needles.length} patterns checked).`);
