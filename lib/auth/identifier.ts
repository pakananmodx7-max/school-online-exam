export const STUDENT_CODE_RE = /^[A-Za-z0-9]{3,20}$/;

/** Student accounts sign in with their code; it maps to a synthetic address. */
export function studentEmail(studentCode: string, domain: string): string {
  return `${studentCode.toLowerCase()}@${domain}`;
}

/**
 * Turns what was typed on the login form into the Auth sign-in address.
 * Anything containing "@" is a staff email; otherwise it must be a student code.
 */
export function identifierToEmail(identifier: string, domain: string): string | null {
  const value = identifier.trim();
  if (value.includes("@")) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254 ? value.toLowerCase() : null;
  }
  return STUDENT_CODE_RE.test(value) ? studentEmail(value, domain) : null;
}
