import { randomInt } from "node:crypto";

// No look-alike characters (0/O, 1/l/I), so a printed password is typed correctly.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Temporary password from a cryptographic random source. */
export function generateTemporaryPassword(length = 10): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHABET[randomInt(ALPHABET.length)];
  }
  return out;
}
