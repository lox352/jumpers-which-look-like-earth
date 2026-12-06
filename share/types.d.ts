/*
 * What the link maker uses of Cloudflare's runtime, written out here so it
 * needs no package of their types: wrangler builds it without checking
 * types, and `npx tsc -p share` checks it against these.
 */

interface D1Result {
  success: boolean;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<D1Result>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface CacheStorage {
  readonly default: Cache;
}

/** A rate limit binding: see wrangler.toml. */
interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
