# Kit Development Guide

How to add a new Kit to the Morel platform. Follow the diet Kit
as the reference implementation.

## What a Kit provides

1. **DB schema** — tables in a dedicated Postgres schema
2. **DB client** — lazy Drizzle client
3. **Kit adapter** — `read()` and `write()` implementations
4. **Skill file** — agent-facing documentation
5. **Entry in the Kit registry** — static definition + adapter registration

A Kit does NOT provide its own API routes or CLI commands — the
platform's generic agent routes (`/api/agent/read`, `/api/agent/write`)
and CLI commands (`morel read`, `morel write`) dispatch to the
adapter automatically.

## Step-by-step

### 1. Create the DB schema

**File:** `lib/db/schema/<kit>.ts`

Use `pgSchema("<kit>")` for namespace isolation:

```typescript
import { pgSchema, text, timestamp, integer, jsonb, index } from "drizzle-orm/pg-core";

export const financeSchema = pgSchema("finance");

export const transactions = financeSchema.table("transactions", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull(),
  // ... Kit-specific columns
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow(),
}, (table) => [
  index("transactions_user_idx").on(table.userId),
]);
```

Conventions:
- Text PKs with `$defaultFn(() => crypto.randomUUID())`
- `userId` is plain text with an index — no cross-schema FK to `public.users`
- integer(0|1) for booleans
- `timestamp("col", { mode: "date" })` for Date objects
- JSONB with `$type<>` for complex nested data
- snake_case column names in the DB, camelCase in Drizzle

### 2. Create the DB client

**File:** `lib/db/<kit>.ts`

```typescript
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema/<kit>";

let cached: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function get<Kit>Db() {
  if (cached) return cached;
  const url = process.env.<KIT>_DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("<KIT>_DATABASE_URL or POSTGRES_URL must be set");
  const sql = neon(url);
  cached = drizzle(sql, { schema });
  return cached;
}
```

If the Kit shares the platform Neon project (default), `POSTGRES_URL`
works. A separate DB is supported via `<KIT>_DATABASE_URL`.

### 3. Register the schema with Drizzle Kit

**Edit:** `drizzle.config.ts`

Add the new schema file and Postgres schema name:

```typescript
export default defineConfig({
  schema: [
    "./lib/db/schema/platform.ts",
    "./lib/db/schema/diet.ts",
    "./lib/db/schema/<kit>.ts",   // ← add
  ],
  schemaFilter: ["public", "diet", "<kit>"],  // ← add
  // ...
});
```

Then `bun run db:push` creates the new schema's tables.

### 4. Implement the Kit adapter

**File:** `lib/kits/<kit>/adapter.ts`

```typescript
import type { KitAdapter, ReadParams, WriteParams, AdapterResult, ResourceDefinition } from "../adapter";
import { get<Kit>Db } from "@/lib/db/<kit>";
import { eq, and, gte, lte, desc } from "drizzle-orm";
import { <table1>, <table2> } from "@/lib/db/schema/<kit>";

export const <kit>Adapter: KitAdapter = {
  slug: "<kit>",

  resources: [
    {
      name: "<resource>",
      description: "Human-readable description",
      readable: true,
      writable: true,
      queryableFields: ["date", "dateRange"],
      readSchema: <ResourceRead>Schema,   // Zod — derived or hand-written
      writeSchema: <ResourceWrite>Schema, // Zod — null if not writable
      version: 1,
    },
    // ... more resources
  ],

  async read({ resource, params, userId }): Promise<AdapterResult<unknown[]>> {
    const db = get<Kit>Db();
    switch (resource) {
      case "<resource>":
        return read<Resource>(db, params, userId);
      default:
        return { ok: false, error: { code: "unknown_resource", message: `Unknown resource: ${resource}` } };
    }
  },

  async write({ resource, params, userId }): Promise<AdapterResult<unknown>> {
    const db = get<Kit>Db();
    switch (resource) {
      case "<resource>":
        return write<Resource>(db, params, userId);
      default:
        return { ok: false, error: { code: "unknown_resource", message: `Unknown resource: ${resource}` } };
    }
  },
};
```

Key rules:
- Always scope queries by `userId` — the adapter is the last defender
- Validate write payloads with Zod before inserting
- Return `{ok: true, data}` or `{ok: false, error: {code, message}}`
- Read functions accept `ReadParams` (date, dateRange, filter, limit, offset, orderBy)
- Write functions accept `WriteParams` (data, optional id for updates)

**Resource schemas.** Every resource must declare `readSchema` (Zod schema
for a single row as returned by `read`), `writeSchema` (Zod for `write`
payloads — `null` if not writable), and `version` (bumped on any
incompatible schema change). The registry serializes these to JSON
Schema for external consumers (community Kits, MCP clients) via
`zod-to-json-schema`.

Authors may build read schemas however they like:

```typescript
// Option A: derive from Drizzle (stays in sync with DB)
import { createSelectSchema } from "drizzle-zod";
const FoodLogReadSchema = createSelectSchema(foodLogs);

// Option B: derive then filter (hide internal columns)
const FoodLogReadSchema = createSelectSchema(foodLogs).omit({
  aiResponse: true,
});

// Option C: hand-write (full control over the public shape)
const FoodLogReadSchema = z.object({ id: z.string(), ... });
```

See `lib/kits/diet/adapter.ts` for a complete reference with 4 resources.

### 5. Register the adapter

**Edit:** `lib/kits/registry.ts`

```typescript
import { <kit>Adapter } from "./<kit>/adapter";

adapters.set("<kit>", <kit>Adapter);

export const KIT_REGISTRY: Record<string, KitDefinition> = {
  diet: buildDefinition(/* ... */),
  <kit>: buildDefinition(
    { slug: "<kit>", name: "<Kit>", description: "..." },
    <kit>Adapter,
  ),
};
```

After this, `list_resources("<kit>")` returns the adapter's resources,
and `read_data` / `write_data` dispatch to it.

Note: Kit enablement is still tracked in the `module_registry` DB table
(name retained for backward compatibility); a future migration will
rename that table.

### 6. Write the Skill file

**File:** `lib/mcp/skills/<kit>.md`

This is agent-facing documentation — the markdown that models read
(via `morel://skills/<kit>` MCP resource) to understand the Kit.

Structure:
- Preamble: what the Kit is, what data it holds
- Per-resource: schema, query examples, write examples
- Common task patterns: multi-step recipes for typical agent workflows
- Cross-Kit correlations: what insights require data from other Kits
- Known limitations: what the adapter doesn't yet support
- Permission scopes: typical grants

See `lib/mcp/skills/diet.md` (534 lines) as the reference.

### 7. Add test infrastructure

**File:** `test/helpers/<kit>-schema-sql.ts`

Hand-write the CREATE TABLE SQL for PGlite testing:

```typescript
export const <KIT>_SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS <kit>;
CREATE TABLE <kit>.<table1> (
  ...
);
`;
```

**File:** `test/helpers/db.ts` — add a `make<Kit>TestDb()` function.

**File:** `lib/kits/<kit>/adapter.test.ts` — adapter tests against PGlite.

### 8. Add environment variable (if using separate DB)

**Edit:** `.env.example`

```bash
# <KIT>_DATABASE_URL=
```

### Summary checklist

- [ ] `lib/db/schema/<kit>.ts` — Drizzle schema in `pgSchema`
- [ ] `lib/db/<kit>.ts` — lazy DB client
- [ ] `drizzle.config.ts` — add schema file + schema name to filter
- [ ] `lib/kits/<kit>/adapter.ts` — read/write implementations
- [ ] `lib/kits/registry.ts` — register adapter + KIT_REGISTRY entry
- [ ] `lib/mcp/skills/<kit>.md` — agent Skill documentation
- [ ] `test/helpers/<kit>-schema-sql.ts` — PGlite test SQL
- [ ] `test/helpers/db.ts` — add `make<Kit>TestDb()`
- [ ] `lib/kits/<kit>/adapter.test.ts` — adapter tests
- [ ] `.env.example` — add DB URL if separate
- [ ] `bun run db:push` — apply new schema
- [ ] `bun run test` — all tests pass

No new API routes, CLI commands, or MCP tools needed. The platform's
generic infrastructure handles dispatch, permissions, and audit
automatically once the adapter is registered.
