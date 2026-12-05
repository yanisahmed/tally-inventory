import "server-only";

import mongoose, { type ClientSession } from "mongoose";

import { env, requireTransactionalCapableDatabase } from "../shared/env";
import { logger } from "../shared/logger";

/**
 * Mongoose connection with a global cache.
 *
 * Next.js reloads modules on edit and may serve requests from several
 * lambdas at once; a module-level cache prevents a connection storm.
 */

type Cached = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  replicaSetChecked: boolean;
};

const globalForMongoose = globalThis as unknown as { __tallyMongoose?: Cached };

const cache: Cached =
  globalForMongoose.__tallyMongoose ?? (globalForMongoose.__tallyMongoose = {
    conn: null,
    promise: null,
    replicaSetChecked: false,
  });

export async function dbConnect(): Promise<typeof mongoose> {
  if (cache.conn) {
    return cache.conn;
  }

  cache.promise ??= mongoose.connect(env.MONGODB_URI, {
    dbName: env.MONGODB_DB_NAME,
    // Fail fast instead of buffering commands while disconnected.
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 10,
    autoIndex: false,
  });

  try {
    cache.conn = await cache.promise;
  } catch (error) {
    cache.promise = null;
    logger.error("db.connect_failed", { error });
    throw error;
  }

  await assertReplicaSet();
  logger.info("db.connected", { dbName: env.MONGODB_DB_NAME });

  return cache.conn;
}

/**
 * Confirms the deployment supports multi-document transactions.
 *
 * Standalone mongod reports no `setName`. Catching that here means a
 * misconfigured database fails at first use with an actionable message,
 * instead of surfacing "Transaction numbers are only allowed on a replica
 * set member or mongos" from inside a sale posting.
 */
async function assertReplicaSet(): Promise<void> {
  if (cache.replicaSetChecked) {
    return;
  }

  requireTransactionalCapableDatabase();

  const admin = mongoose.connection.db?.admin();
  if (!admin) {
    throw new Error("MongoDB connection has no admin database handle");
  }

  const hello = (await admin.command({ hello: 1 })) as {
    setName?: string;
    msg?: string;
    isWritablePrimary?: boolean;
  };

  if (hello.setName === undefined && hello.msg !== "isdbgrid") {
    if (env.ALLOW_STANDALONE_DB) {
      logger.warn("db.standalone_detected", {
        detail:
          "No replica set name reported. Financial transactions will fail at runtime. Set ALLOW_STANDALONE_DB only for non-financial experiments.",
      });
    } else {
      throw new Error(
        [
          "MongoDB is running standalone (no replica set), so multi-document",
          "transactions are unavailable. Point MONGODB_URI at an Atlas cluster,",
          "or convert the local server to a replica set (--replSet rs0 plus",
          "rs.initiate()) and set ALLOW_STANDALONE_DB=true.",
        ].join(" "),
      );
    }
  }

  cache.replicaSetChecked = true;
}

export async function dbDisconnect(): Promise<void> {
  await mongoose.disconnect();
  cache.conn = null;
  cache.promise = null;
  cache.replicaSetChecked = false;
}

export function isConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

export type { ClientSession };