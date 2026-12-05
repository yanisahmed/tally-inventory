import type { ClientSession, Model, QueryFilter, Types, UpdateQuery } from "mongoose";

import { errors } from "../shared/errors";

/**
 * Tenant-scoped repository.
 *
 * Every query against a per-business collection must carry `businessId`, and
 * that value comes from the session — never from the request body or query
 * string. Wrapping the model here means a service physically cannot forget the
 * filter: there is no method that runs without it. A foreign id then simply
 * matches nothing, which surfaces as 404 (not 403), so an attacker learns
 * neither the existence of another business's rows nor anything about them.
 */

export interface ScopeContext {
  businessId: Types.ObjectId;
  userId: Types.ObjectId;
}

/** The minimal shape every scoped document carries. */
export interface ScopedDoc {
  businessId: Types.ObjectId;
}

export interface QueryOptions {
  session?: ClientSession | null;
  sort?: Record<string, 1 | -1>;
  limit?: number;
  skip?: number;
}

export interface ScopedRepo<T extends ScopedDoc> {
  readonly ctx: ScopeContext;
  readonly model: Model<T>;
  /** Merges `businessId` into a caller-supplied filter. */
  filter(where?: QueryFilter<T>): QueryFilter<T>;
  find(where?: QueryFilter<T>, options?: QueryOptions): Promise<T[]>;
  findOne(where?: QueryFilter<T>, options?: QueryOptions): Promise<T | null>;
  findById(id: unknown, options?: QueryOptions): Promise<T | null>;
  /** Like findById but throws a 404 when absent or foreign. */
  requireById(id: unknown, options?: QueryOptions): Promise<T>;
  exists(where?: QueryFilter<T>, options?: QueryOptions): Promise<boolean>;
  count(where?: QueryFilter<T>, options?: QueryOptions): Promise<number>;
  create(doc: Omit<T, "businessId">, options?: { session?: ClientSession | null }): Promise<T>;
  updateOne(
    where: QueryFilter<T>,
    update: UpdateQuery<T>,
    options?: { session?: ClientSession | null; upsert?: boolean },
  ): Promise<T | null>;
}

export function scopedRepo<T extends ScopedDoc>(model: Model<T>, ctx: ScopeContext): ScopedRepo<T> {
  /**
   * Merges the tenant filter last, so a caller-supplied `businessId` can never
   * override the one from the session.
   */
  const filter = (where: QueryFilter<T> = {}): QueryFilter<T> => ({
    ...where,
    businessId: ctx.businessId,
  });

  return {
    ctx,
    model,
    filter,

    async find(where, options = {}) {
      let query = model.find(filter(where), null, { session: options.session ?? null });
      if (options.sort) query = query.sort(options.sort);
      if (options.skip !== undefined) query = query.skip(options.skip);
      if (options.limit !== undefined) query = query.limit(options.limit);
      return query.lean<T[]>();
    },

    async findOne(where, options = {}) {
      let query = model.findOne(filter(where), null, { session: options.session ?? null });
      if (options.sort) query = query.sort(options.sort);
      return query.lean<T>();
    },

    async findById(id, options = {}) {
      return model
        .findOne({ _id: id, businessId: ctx.businessId } as QueryFilter<T>, null, {
          session: options.session ?? null,
        })
        .lean<T>();
    },

    async requireById(id, options = {}) {
      const doc = await this.findById(id, options);
      if (!doc) {
        throw errors.notFound();
      }
      return doc;
    },

    async exists(where, options = {}) {
      // `exists` takes no session option in Mongoose 9, so a limit-1 count is
      // used instead — it is equally cheap and stays inside the transaction.
      const count = await model.countDocuments(filter(where), {
        session: options.session ?? undefined,
        limit: 1,
      });
      return count > 0;
    },

    async count(where, options = {}) {
      return model.countDocuments(filter(where), { session: options.session ?? undefined });
    },

    async create(doc, options = {}) {
      // The business id from the context wins over anything passed in, so a
      // caller cannot plant a row in another tenant.
      const instance = new model({ ...doc, businessId: ctx.businessId });
      await instance.save({ session: options.session ?? undefined });
      return instance.toObject() as T;
    },

    async updateOne(where, update, options = {}) {
      return model
        .findOneAndUpdate(filter(where), update, {
          session: options.session ?? null,
          upsert: options.upsert ?? false,
          returnDocument: "after",
        })
        .lean<T>();
    },
  };
}
