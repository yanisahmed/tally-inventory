import "server-only";

import { hash, parseOptions, verify, type Options } from "@node-rs/argon2";

/**
 * Password hashing with argon2id.
 *
 * Parameters follow OWASP's "second choice" baseline (19 MiB, t=2, p=1) and
 * are stored inside the PHC string, so raising them later does not invalidate
 * existing hashes. `needsRehash` lets the login path upgrade a user's hash
 * transparently once policy changes.
 *
 * `Algorithm` is declared as an ambient const enum, which `isolatedModules`
 * forbids reading at runtime, so argon2id is spelled as the numeric value the
 * enum assigns (2) instead of `Algorithm.Argon2id`.
 */

const ARGON2ID = 2;

const HASH_OPTIONS: Options = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

/**
 * A real hash of a fixed throwaway value, verified against when no user
 * matches a login attempt. Keeps the response time of "unknown phone" close
 * to "wrong password" so timing cannot be used to enumerate accounts.
 *
 * Computed on first use rather than hardcoded: a made-up base64 string would
 * make `verify` throw immediately, which is fast — the opposite of the point.
 */
let dummyHashPromise: Promise<string> | null = null;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, HASH_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password, HASH_OPTIONS);
  } catch {
    // A malformed stored hash must read as "wrong password", never crash login.
    return false;
  }
}

/** Burns comparable CPU time when no real hash exists to check. */
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHashPromise ??= hash("dummy-password-for-timing-parity", HASH_OPTIONS);
  await verifyPassword(await dummyHashPromise, password);
}

export function needsRehash(passwordHash: string): boolean {
  try {
    const parsed = parseOptions(passwordHash);
    return (
      parsed.memoryCost < (HASH_OPTIONS.memoryCost ?? 0) ||
      parsed.timeCost < (HASH_OPTIONS.timeCost ?? 0) ||
      parsed.algorithm !== ARGON2ID
    );
  } catch {
    return true;
  }
}
