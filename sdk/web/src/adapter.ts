/**
 * Kit adapter contract. Every pluggable Kit (diet, finance, ...)
 * implements `KitAdapter` to translate generic agent read/write
 * requests into Kit-specific DB operations.
 *
 * The adapter layer is the last line of defense for user scoping —
 * even though the platform layer resolves `userId` from the bearer
 * session, the adapter MUST re-scope every query by `userId`.
 */

import type { ZodTypeAny } from "zod";

export interface ReadParams {
  /** Optional single-day filter (YYYY-MM-DD) for date-indexed resources. */
  date?: string;
  /** Optional inclusive date range. */
  dateRange?: { start: string; end: string };
  /** Free-form filter — key/value pairs matching resource fields. */
  filter?: Record<string, unknown>;
  /** Pagination. */
  limit?: number;
  offset?: number;
  /** Sort direction for the resource's natural ordering column. */
  orderBy?: "asc" | "desc";
}

export interface WriteParams {
  data: Record<string, unknown>;
  /** Optional ID when updating an existing record. */
  id?: string;
}

export type AdapterErrorCode =
  | "invalid_input"
  | "unknown_resource"
  | "not_found"
  | "internal_error";

export interface AdapterError {
  code: AdapterErrorCode;
  message: string;
  details?: unknown;
}

export type AdapterResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AdapterError };

export interface ResourceDefinition {
  name: string;
  description: string;
  readable: boolean;
  writable: boolean;
  queryableFields: string[];
  /**
   * Zod schema describing the shape of a single row as returned by
   * `read`. Serialized to JSON Schema for external/agent consumers
   * (community Kit authors, MCP clients). Authors may derive this
   * from Drizzle via `drizzle-zod` or hand-write it when fields
   * should be transformed or hidden.
   */
  readSchema: ZodTypeAny;
  /**
   * Zod schema for `write` payloads. `null` when the resource is
   * read-only — readable resources without a write surface should
   * set `writable: false` and `writeSchema: null`.
   */
  writeSchema: ZodTypeAny | null;
  /**
   * Monotonically-increasing version for this resource's public
   * contract. Bump on any incompatible change to read or write
   * schemas so downstream Kits can declare compatibility ranges.
   */
  version: number;
}

export interface KitAdapter {
  slug: string;
  resources: ResourceDefinition[];

  /**
   * Read data from a resource. The adapter is responsible for translating
   * `params` into a module-specific query.
   *
   * The adapter MUST scope all queries by `userId` — never return data
   * belonging to other users, regardless of what the caller passes.
   */
  read(args: {
    resource: string;
    params: ReadParams;
    userId: string;
  }): Promise<AdapterResult<unknown[]>>;

  /**
   * Write (insert or update) data in a resource. Always an insert unless
   * `params.id` is provided, in which case the adapter must verify the
   * record belongs to `userId` before updating.
   */
  write(args: {
    resource: string;
    params: WriteParams;
    userId: string;
  }): Promise<AdapterResult<unknown>>;
}
