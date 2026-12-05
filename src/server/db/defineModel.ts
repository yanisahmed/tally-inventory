import mongoose from "mongoose";

/**
 * Registers a Mongoose model once, even across Next.js hot reloads.
 *
 * Next.js re-evaluates modules on edit; calling `mongoose.model` twice for the
 * same name throws OverwriteModelError. Reusing the existing registration
 * keeps dev reloads and serverless cold starts safe.
 *
 * Schemas are always given an explicit document type parameter. Letting
 * Mongoose 9 infer it from the schema triggers pathological generic expansion
 * that exhausts the TypeScript heap on larger models.
 */
export function defineModel<T>(
  name: string,
  schema: mongoose.Schema<T>,
  collection: string,
): mongoose.Model<T> {
  const existing = mongoose.models[name] as mongoose.Model<T> | undefined;
  if (existing) {
    return existing;
  }
  return mongoose.model<T>(name, schema, collection);
}
