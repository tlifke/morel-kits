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
  /** Optional inclusive date range (YYYY-MM-DD .. YYYY-MM-DD). */
  dateRange?: { start: string; end: string };
  /**
   * Free-form filter — key/value pairs matching resource fields. When
   * the resource declares `filterSchema`, the platform validates this
   * before dispatching to the adapter. Adapters may also re-validate
   * for sharper error messages.
   */
  filter?: Record<string, unknown>;
  /** Pagination. */
  limit?: number;
  offset?: number;
  /** Sort direction for the resource's natural ordering column. */
  orderBy?: "asc" | "desc";
}

export interface ViewParams {
  /**
   * Free-form filter scoping the derived view (e.g. `programId` for
   * a per-program advancement state). Validated against the view's
   * declared `paramsSchema` if present.
   */
  filter?: Record<string, unknown>;
}

/**
 * Single-write payload. When `id` is present this is an update;
 * when absent it is a create. Validated against `createSchema` or
 * `updateSchema` accordingly.
 */
export interface WriteSingleParams {
  data: Record<string, unknown>;
  id?: string;
}

/**
 * Bulk-create payload. Every item is an insert (no id). For bulk
 * updates, call `update` per row — bulk updates are intentionally
 * not part of the contract since correctness depends on per-row
 * authorization checks.
 */
export interface WriteBulkParams {
  items: Record<string, unknown>[];
}

export type WriteParams = WriteSingleParams | WriteBulkParams;

export function isBulkWrite(p: WriteParams): p is WriteBulkParams {
  return "items" in p && Array.isArray((p as WriteBulkParams).items);
}

export interface RemoveParams {
  id: string;
}

export type AdapterErrorCode =
  | "invalid_input"
  | "unknown_resource"
  | "unknown_view"
  | "not_found"
  | "operation_not_supported"
  | "internal_error";

export interface AdapterError {
  code: AdapterErrorCode;
  message: string;
  details?: unknown;
}

export type AdapterResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AdapterError };

// ============================================================
// Resource and view definitions
// ============================================================

/**
 * A named, computed read on a resource. Derived views surface
 * stateful answers the agent (or UI) needs but the contract doesn't
 * naturally expose as rows — e.g. "is the runner ready to advance?",
 * "what's my macro budget remaining today?", "what subjects are
 * stale and need a check-in?".
 *
 * Views are read-only. They cannot be cached automatically by the
 * platform — Kits that want caching should implement it inside the
 * adapter.
 */
export interface DerivedViewDefinition {
  name: string;
  description: string;
  /**
   * Zod schema for the view's parameters (the `filter` object passed
   * via `ViewParams`). Optional — omit for parameterless views.
   */
  paramsSchema?: ZodTypeAny;
  /** Zod schema for the view's return payload. */
  schema: ZodTypeAny;
  version: number;
}

export interface ResourceDefinition {
  name: string;
  description: string;
  /**
   * Human-readable list of fields the agent can pass in `params.filter`.
   * Authoritative validation comes from `filterSchema` when present.
   */
  queryableFields: string[];
  /**
   * Optional Zod schema for the entire `params.filter` object. When
   * declared, the platform validates filters before calling the
   * adapter and rejects malformed input with a 400. Highly recommended
   * for any resource an external client will query.
   */
  filterSchema?: ZodTypeAny;
  /** Schema describing one row as returned by `read`. Always required. */
  readSchema: ZodTypeAny;
  /**
   * Schema for create payloads (single via `data`, bulk via each item
   * in `items`). `null` means the resource is not creatable.
   */
  createSchema: ZodTypeAny | null;
  /**
   * Schema for update payloads (the `data` object when `id` is present).
   * `null` means the resource is not updatable.
   */
  updateSchema: ZodTypeAny | null;
  /**
   * Whether `remove` is supported. Delete takes only `{id}`; no schema.
   * Defaults to false — opting in is deliberate, since destructive
   * operations get their own permission grant.
   */
  removable: boolean;
  /**
   * Named derived views attached to this resource. Defaults to none.
   * The platform exposes them via `view_data` and `/api/agent/view`.
   */
  derived?: DerivedViewDefinition[];
  /**
   * Monotonically-increasing version for this resource's public
   * contract. Bump on any incompatible change to read/create/update
   * schemas or derived view shapes.
   */
  version: number;
}

// ============================================================
// Adapter interface
// ============================================================

/**
 * `read` and `resources` are mandatory. Mutation methods are optional —
 * adapters only implement what their resources support. The platform
 * routes calls based on the resource definition and refuses to dispatch
 * unsupported operations with `operation_not_supported`.
 */
export interface KitAdapter {
  slug: string;
  resources: ResourceDefinition[];

  /**
   * Read rows from a resource. The adapter MUST scope all queries by
   * `userId` — never return data belonging to other users.
   */
  read(args: {
    resource: string;
    params: ReadParams;
    userId: string;
  }): Promise<AdapterResult<unknown[]>>;

  /**
   * Read a named derived view. Only called when the resource declares
   * the view. Adapter must implement if any of its resources have
   * `derived` entries.
   */
  view?(args: {
    resource: string;
    view: string;
    params: ViewParams;
    userId: string;
  }): Promise<AdapterResult<unknown>>;

  /**
   * Insert one row (when `params` is `WriteSingleParams` with no `id`)
   * or many rows (when `params` is `WriteBulkParams`), or update one
   * row by id (when `params` is `WriteSingleParams` with `id`).
   *
   * Adapter must implement if any resource has a non-null
   * `createSchema` or `updateSchema`.
   */
  write?(args: {
    resource: string;
    params: WriteParams;
    userId: string;
  }): Promise<AdapterResult<unknown>>;

  /**
   * Delete one row by id. Adapter must implement if any resource has
   * `removable: true`. Returns `{id}` on success — no row data, since
   * the row is gone.
   */
  remove?(args: {
    resource: string;
    params: RemoveParams;
    userId: string;
  }): Promise<AdapterResult<{ id: string }>>;
}
