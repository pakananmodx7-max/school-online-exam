import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}`);
  }
  return value;
}

/** Server-side configuration. None of these names start with NEXT_PUBLIC_. */
export const env = {
  get supabaseUrl() {
    return required("SUPABASE_URL");
  },
  get supabasePublishableKey() {
    return required("SUPABASE_PUBLISHABLE_KEY");
  },
  get supabaseServiceRoleKey() {
    return required("SUPABASE_SERVICE_ROLE_KEY");
  },
  /** Domain of the synthetic sign-in address given to student accounts. */
  get studentEmailDomain() {
    return process.env.STUDENT_EMAIL_DOMAIN || "students.exam.invalid";
  },
  /** Turnstile site key (public by design). Empty disables the widget, e.g. locally. */
  get turnstileSiteKey() {
    return process.env.TURNSTILE_SITE_KEY || "";
  },
};
