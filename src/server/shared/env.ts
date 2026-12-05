import { z } from "zod";

/**
 * Environment validation, parsed once at module load.
 *
 * Anything that reaches production without a valid config should fail at
 * boot rather than midway through a financial transaction.
 */

const isProduction = process.env.NODE_ENV === "production";

const mongoUriSchema = z.string().min(1, "MONGODB_URI is required").refine(
  (uri) => uri.startsWith("mongodb://") || uri.startsWith("mongodb+srv://"),
  "MONGODB_URI must start with mongodb:// or mongodb+srv://",
);

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  MONGODB_URI: mongoUriSchema,
  MONGODB_DB_NAME: z.string().min(1).default("tally"),

  /**
   * Escape hatch for a local throwaway database. Standalone mongod has no
   * multi-document transactions, so financial writes will fail at runtime.
   */
  ALLOW_STANDALONE_DB: z
    .string()
    .optional()
    .transform((value) => value === "true"),

  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters")
    .default(isProduction ? "" : "dev-only-session-secret-not-for-production-use"),

  APP_URL: z.string().url().default("http://localhost:3000"),

  /** Business timezone; a business may override it later. */
  DEFAULT_TIMEZONE: z.string().default("Asia/Dhaka"),

  /** Default backdating window for postings, in days. */
  MAX_BACKDATE_DAYS: z.coerce.number().int().min(0).max(365).default(90),

  /** Leave empty to disable the limiter (local dev). */
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
});

export type Env = {
  NODE_ENV: "development" | "test" | "production";
  MONGODB_URI: string;
  MONGODB_DB_NAME: string;
  ALLOW_STANDALONE_DB: boolean;
  SESSION_SECRET: string;
  APP_URL: string;
  DEFAULT_TIMEZONE: string;
  MAX_BACKDATE_DAYS: number;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  isProduction: boolean;
  isTest: boolean;
};

function isLocalHost(uri: string): boolean {
  return /@?(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(uri);
}

function loadEnv(): Env {
  const parsed = rawEnvSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  const value = parsed.data;

  if (value.NODE_ENV === "production") {
    if (value.SESSION_SECRET.length < 32) {
      throw new Error("SESSION_SECRET must be set to at least 32 characters in production");
    }
    if (isLocalHost(value.MONGODB_URI) && !value.ALLOW_STANDALONE_DB) {
      throw new Error(
        "MONGODB_URI points at localhost in production. Set ALLOW_STANDALONE_DB=true only for a throwaway local build.",
      );
    }
  }

  return {
    ...value,
    isProduction: value.NODE_ENV === "production",
    isTest: value.NODE_ENV === "test",
  };
}

let cachedEnv: Env | null = null;

function getEnv(): Env {
  cachedEnv ??= loadEnv();
  return cachedEnv;
}

/**
 * Lazily-validated environment.
 *
 * Validation runs on first property access, not at import. Next.js imports
 * server modules while collecting page data at build time, and a build image
 * often lacks runtime secrets; failing there would couple the build to
 * runtime configuration. The first real request still fails fast.
 */
export const env: Env = new Proxy({} as Env, {
  get(_target, property) {
    return getEnv()[property as keyof Env];
  },
  has(_target, property) {
    return property in getEnv();
  },
  ownKeys() {
    return Reflect.ownKeys(getEnv());
  },
  getOwnPropertyDescriptor(_target, property) {
    return Reflect.getOwnPropertyDescriptor(getEnv(), property);
  },
});

/**
 * Guard used by the connection layer before any transactional write.
 *
 * A standalone server throws `Transaction numbers are only allowed on a
 * replica set member or mongos` deep inside a posting. Failing here instead
 * turns a confusing data bug into a clear configuration error.
 */
export function requireTransactionalCapableDatabase(): void {
  if (isLocalHost(env.MONGODB_URI) && !env.ALLOW_STANDALONE_DB) {
    throw new Error(
      [
        "MONGODB_URI points at a local server, which is not guaranteed to support",
        "multi-document transactions. Use a MongoDB Atlas URI (a replica set),",
        "or set ALLOW_STANDALONE_DB=true if you have converted your local",
        "mongod to a replica set (mongod --replSet rs0 + rs.initiate()).",
      ].join(" "),
    );
  }
}