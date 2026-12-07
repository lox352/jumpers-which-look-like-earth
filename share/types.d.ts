/*
 * What the link maker uses of Cloudflare's runtime, written out here so it
 * needs no package of their types: wrangler builds it without checking
 * types, and `npx tsc -p share` checks it against these.
 */

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  /** Should the Worker fail, the request goes on to the origin, as if the Worker were not there. */
  passThroughOnException(): void;
}

interface CacheStorage {
  readonly default: Cache;
}

/** An R2 bucket binding: see wrangler.toml. */
interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
}

interface R2ObjectBody {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** A rate limit binding: see wrangler.toml. */
interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The kernel, compiled as the Worker is built; and what it keeps, as bytes. See wrangler.toml's rules. */
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
declare module "*.bin" {
  const bytes: ArrayBuffer;
  export default bytes;
}
declare module "*.at" {
  const bytes: ArrayBuffer;
  export default bytes;
}
