import { randomInt } from "crypto";

// No 0/O or 1/I, so a passcode is easy to read out loud.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LENGTH = 6;

/** Cryptographically secure room passcode. */
export function generatePasscode(): string {
  return Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}
