import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dbConnect, dbDisconnect } from "@/server/db/mongoose";
import { hashPassword, needsRehash, verifyPassword } from "@/server/modules/auth/password";
import {
  createPasswordResetToken,
  registerUser,
  resetPassword,
  verifyCredentials,
} from "@/server/modules/auth/auth.service";
import { Session } from "@/server/modules/auth/session.model";
import { User } from "@/server/modules/auth/user.model";
import { Business } from "@/server/modules/business/business.model";
import { BusinessMembership } from "@/server/modules/business/membership.model";
import { issueSession, resolveSession, revokeSession } from "@/server/modules/auth/session.service";
import { normalizeBdPhone } from "@/server/shared/phone";

/**
 * Integration tests for auth and onboarding.
 *
 * These run against a real replica set because registration is a multi-document
 * transaction: a user without a business (or a business without a membership)
 * must be impossible even when a step fails.
 */

const PHONE = "01712345678";
const PASSWORD = "S3cret-pass";

beforeAll(async () => {
  await dbConnect();

  // autoIndex is off in production, so the unique indexes these tests rely on
  // must be built explicitly. Drop first so a stale failed run cannot block it.
  for (const model of [User, Session, Business, BusinessMembership]) {
    await model.collection.drop().catch(() => undefined);
    await model.createIndexes();
  }
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Session.deleteMany({}),
    Business.deleteMany({}),
    BusinessMembership.deleteMany({}),
  ]);
});

afterAll(async () => {
  await Promise.all([
    User.deleteMany({}),
    Session.deleteMany({}),
    Business.deleteMany({}),
    BusinessMembership.deleteMany({}),
  ]);
  await dbDisconnect();
});

async function register(overrides: Partial<Parameters<typeof registerUser>[0]> = {}) {
  return registerUser({
    phoneNormalized: normalizeBdPhone(PHONE)!,
    password: PASSWORD,
    name: "রহিম উদ্দিন",
    businessName: "রহিম স্টোর",
    ...overrides,
  });
}

describe("password hashing", () => {
  it("produces a verifiable argon2id hash that is not the plaintext", async () => {
    const hash = await hashPassword(PASSWORD);
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain(PASSWORD);
    expect(await verifyPassword(hash, PASSWORD)).toBe(true);
    expect(await verifyPassword(hash, "wrong-password")).toBe(false);
  });

  it("salts: the same password hashes differently each time", async () => {
    const [a, b] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);
    expect(a).not.toBe(b);
  });

  it("treats a corrupt stored hash as a failed verification, not a crash", async () => {
    expect(await verifyPassword("not-a-hash", PASSWORD)).toBe(false);
  });

  it("does not request a rehash for a hash made with current parameters", async () => {
    expect(needsRehash(await hashPassword(PASSWORD))).toBe(false);
  });
});

describe("registration", () => {
  it("creates user, business and owner membership atomically", async () => {
    const result = await register();

    expect(result.user.phone).toBe("+8801712345678");

    const user = await User.findById(result.userId).lean();
    const business = await Business.findById(result.business.id).lean();
    const membership = await BusinessMembership.findOne({
      userId: result.userId,
      businessId: business!._id,
    }).lean();

    expect(user?.status).toBe("active");
    expect(business?.name).toBe("রহিম স্টোর");
    expect(business?.currency).toBe("BDT");
    expect(business?.timezone).toBe("Asia/Dhaka");
    // Defaults that govern financial behaviour must be safe by default.
    expect(business?.allowNegativeStock).toBe(false);
    expect(membership?.role).toBe("owner");
    expect(membership?.status).toBe("active");
  });

  it("never stores the password in plaintext", async () => {
    const result = await register();
    const user = await User.findById(result.userId).select("+passwordHash").lean();
    expect(user?.passwordHash).not.toBe(PASSWORD);
    expect(user?.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("rejects a duplicate phone with a conflict, leaving one account", async () => {
    await register();
    await expect(register()).rejects.toMatchObject({ code: "CONFLICT" });

    expect(await User.countDocuments({})).toBe(1);
    expect(await Business.countDocuments({})).toBe(1);
  });

  it("treats the same number written differently as the same account", async () => {
    await register({ phoneNormalized: normalizeBdPhone("01712345678")! });
    await expect(
      register({ phoneNormalized: normalizeBdPhone("+8801712345678")! }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("credential verification", () => {
  it("accepts the correct password", async () => {
    await register();
    const { user } = await verifyCredentials(PHONE, PASSWORD);
    expect(user.phone).toBe("+8801712345678");
  });

  it("accepts a differently formatted but equivalent phone", async () => {
    await register();
    const { user } = await verifyCredentials("+8801712345678", PASSWORD);
    expect(user.name).toBe("রহিম উদ্দিন");
  });

  it("rejects a wrong password with the generic message", async () => {
    await register();
    await expect(verifyCredentials(PHONE, "wrong-password")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("rejects an unknown number instead of revealing it is unknown", async () => {
    await expect(verifyCredentials("01799999999", PASSWORD)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("refuses a suspended user even with the right password", async () => {
    const result = await register();
    await User.updateOne({ _id: result.userId }, { $set: { status: "suspended" } });

    await expect(verifyCredentials(PHONE, PASSWORD)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });
});

describe("sessions", () => {
  it("issues a token whose hash — not the token — is stored", async () => {
    const { userId } = await register();
    const issued = await issueSession(userId, { userAgent: "vitest", ip: "127.0.0.1" });

    expect(issued.token).not.toHaveLength(0);

    const stored = await Session.findOne({ userId }).lean();
    expect(stored).not.toBeNull();
    expect(stored?.tokenHash).not.toBe(issued.token);
    // The raw token must never be recoverable from the row.
    expect(JSON.stringify(stored)).not.toContain(issued.token);
  });

  it("resolves a valid token to its session", async () => {
    const { userId } = await register();
    const issued = await issueSession(userId, { userAgent: "vitest", ip: "127.0.0.1" });

    const resolved = await resolveSession(issued.token);
    expect(resolved?.userId.toString()).toBe(userId.toString());
  });

  it("returns null for an unknown token", async () => {
    expect(await resolveSession("definitely-not-a-real-token")).toBeNull();
  });

  it("stops resolving after revocation — logout is immediate", async () => {
    const { userId } = await register();
    const issued = await issueSession(userId, { userAgent: "vitest", ip: "127.0.0.1" });

    await revokeSession(issued.token);

    expect(await resolveSession(issued.token)).toBeNull();
  });

  it("refuses an expired session even if the row still exists", async () => {
    const { userId } = await register();
    const issued = await issueSession(userId, { userAgent: "vitest", ip: "127.0.0.1" });

    // The TTL monitor can lag by up to a minute; expiry must be enforced by
    // the query itself, not delegated to the background reaper.
    await Session.updateOne(
      { userId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    expect(await resolveSession(issued.token)).toBeNull();
  });
});

describe("password reset", () => {
  it("returns null for an unknown number without revealing it", async () => {
    expect(await createPasswordResetToken("01799999999")).toBeNull();
  });

  it("issues a token, allows one reset, and refuses a replay", async () => {
    await register();

    const issued = await createPasswordResetToken(PHONE);
    expect(issued).not.toBeNull();

    await resetPassword(issued!.token, "Brand-new-pass-1");

    // Old password is dead, new one works.
    await expect(verifyCredentials(PHONE, PASSWORD)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    await expect(verifyCredentials(PHONE, "Brand-new-pass-1")).resolves.toBeTruthy();

    // A second use of the same token must fail.
    await expect(resetPassword(issued!.token, "Another-pass-2")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("signs out every existing session when the password changes", async () => {
    const { userId } = await register();
    const first = await issueSession(userId, { userAgent: "phone", ip: "1.1.1.1" });
    const second = await issueSession(userId, { userAgent: "laptop", ip: "2.2.2.2" });

    const issued = await createPasswordResetToken(PHONE);
    await resetPassword(issued!.token, "Brand-new-pass-1");

    // A password reset must evict anyone already holding a session.
    expect(await resolveSession(first.token)).toBeNull();
    expect(await resolveSession(second.token)).toBeNull();
  });

  it("rejects an expired token", async () => {
    await register();
    const issued = await createPasswordResetToken(PHONE);

    await User.updateOne(
      { phoneNormalized: "+8801712345678" },
      { $set: { resetTokenExpiresAt: new Date(Date.now() - 1000) } },
    );

    await expect(resetPassword(issued!.token, "Brand-new-pass-1")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("is isolated per user: a token from one account cannot reset another", async () => {
    await register();
    const otherResult = await registerUser({
      phoneNormalized: normalizeBdPhone("01898765432")!,
      password: PASSWORD,
      name: "করিম",
      businessName: "করিম স্টোর",
    });

    const issued = await createPasswordResetToken(PHONE);
    await resetPassword(issued!.token, "Brand-new-pass-1");

    // The second user's password must be untouched.
    await expect(verifyCredentials("01898765432", PASSWORD)).resolves.toBeTruthy();
    expect(otherResult.userId).toBeDefined();
  });
});

describe("isolation", () => {
  it("keeps two businesses' data separate by businessId", async () => {
    const a = await register();
    const b = await registerUser({
      phoneNormalized: normalizeBdPhone("01898765432")!,
      password: PASSWORD,
      name: "করিম",
      businessName: "করিম স্টোর",
    });

    expect(a.business.id).not.toBe(b.business.id);

    const memberships = await BusinessMembership.find({}).lean();
    expect(memberships).toHaveLength(2);

    const businessesForA = await BusinessMembership.find({
      userId: new mongoose.Types.ObjectId(a.user.id),
    }).lean();
    expect(businessesForA).toHaveLength(1);
    expect(businessesForA[0]!.businessId.toString()).toBe(a.business.id);
  });
});