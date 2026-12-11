import { drizzle } from "drizzle-orm/d1";

// No `{ schema }` here: it only serves relational queries (`db.query.*`), which nothing uses, and it makes drizzle
// walk all ~50 tables on every call (about 0.5 ms of CPU each time, 3 to 4 ms for the first call in an isolate,
// measured on Cloudflare with a scratch Worker). The free plan allows 10 ms a request, and most routes call this several times.
export function getDb(d1?: D1Database) {
  const dbInstance = d1 || ((process.env as any).DB as D1Database);
  return drizzle(dbInstance);
}

export type DbClient = ReturnType<typeof getDb>;
