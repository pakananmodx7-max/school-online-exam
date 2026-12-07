// Creates the first Academic Admin. Refuses if one already exists.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/bootstrap-admin.mjs admin@school.ac.th "ชื่อ นามสกุล"
//
// Prints a temporary password once; the admin must change it at first sign-in.
import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const [email, fullName] = process.argv.slice(2);
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !fullName || !url || !key) {
  console.error('usage: node scripts/bootstrap-admin.mjs <email> "<full name>" (with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set)');
  process.exit(2);
}

const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
const password = process.env.BOOTSTRAP_PASSWORD || Array.from({ length: 14 }, () => alphabet[randomInt(alphabet.length)]).join("");

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
if (error) {
  console.error("Could not create the auth user:", error.message);
  process.exit(1);
}

const { error: profileError } = await supabase.rpc("svc_bootstrap_admin", {
  p_user_id: data.user.id,
  p_email: email,
  p_full_name: fullName,
});
if (profileError) {
  await supabase.auth.admin.deleteUser(data.user.id);
  console.error("Could not create the admin profile:", profileError.message);
  process.exit(1);
}

console.log(`Academic Admin created: ${email}`);
if (!process.env.BOOTSTRAP_PASSWORD) console.log(`Temporary password: ${password}`);
