# Kit Development Guide

How to add a new Kit to the Morel platform. The Running Kit
(`lib/kits/running/`) is the most current reference; the Learning Kit
shows the foundational+extension pattern; the Diet Kit is the oldest
and uses the simplest write surface (create-only for most resources).

## What a Kit provides

1. **DB schema** — tables in a dedicated Postgres schema
2. **DB client** — lazy Drizzle client
3. **Kit adapter** — `read`, optional `view`, `write`, optional `remove`
4. **Skill file** — agent-facing documentation
5. **Entry in the Kit registry** — static metadata + adapter registration

A Kit does NOT provide its own API routes or CLI commands — the
platform's generic agent routes (`/api/agent/{read,view,write,remove}`)
and CLI commands (`morel {read,view,write,remove}`) dispatch to the
adapter automatically based on the resource definition.

## Operations

The contract defines five operations. Each is opt-in per resource via
the resource definition:

| Op | When supported | Schema required |
|----|----------------|-----------------|
| `read` | Always | `readSchema` |
| `view` | Resource declares one or more `derived` views | `derived[].schema` (and optionally `paramsSchema`) |
| `write` (create) | `createSchema !== null` | `createSchema` |
| `write` (update) | `updateSchema !== null` | `updateSchema` |
| `write` (bulk) | `createSchema !== null` (always available when create is) | `createSchema` per item |
| `remove` | `removable: true` | None — takes only `{id}` |

The platform refuses to dispatch an operation the resource doesn't
declare support for, returning `operation_not_supported`. This is
authoritative — adapter authors don't need to repeat the check inside
their methods (though they can still defensively).

### Why split create / update / remove?

- **Create vs update** were historically routed through one
  `write_data` tool with `id`-presence as the discriminator. They keep
  using one tool, but with **separate Zod schemas** so an external Kit
  consumer can see what's required for create vs. update without
  guessing. Update schemas are typically `createSchema.partial()` minus
  immutable fields (slugs, parent ids).
- **Remove** is a separate op AND a separate access type (`delete`).
  A `write` grant does NOT imply `delete` — destructive operations get
  their own consent moment by design. Routes mark the `delete`
  capability check explicitly.

### Why not bulk update?

Bulk *updates* are intentionally not in the contract. Each row's update
needs its own ownership check (id belongs to user) and that's better
expressed as a loop of single updates than as a single bulk op whose
authorization story is fuzzy. Bulk *creates* are safe because every
item carries the same `userId` scoping.

### Derived views

A `view` is a named, computed read on a resource. Use views when the
agent (or UI) needs a stateful answer that isn't naturally a row —
"is the runner ready to advance?", "what's my macro budget today?",
"which subjects are stale?".

Each view declares:
- `name` — string, unique within its resource
- `description` — for the Skill / discoverability
- `paramsSchema` — Zod schema for the filter parameters (optional)
- `schema` — Zod schema for the view's return payload
- `version` — bumped on shape changes

Views are computed inside the adapter; the platform is purely a router
+ permission checker. Caching, if any, lives in the adapter.

Views inherit the resource's read permission — if you can read the
resource you can call any of its views. A view's implementation may
query other resources; that's the Kit author's responsibility to scope
appropriately by `userId`.

## Step-by-step

### 1. Create the DB schema

**File:** `lib/db/schema/<kit>.ts`

Use `pgSchema("<kit>")` for namespace isolation:

```typescript
import { pgSchema, text, timestamp, integer, jsonb, index } from "drizzle-orm/pg-core";

export const fitnessSchema = pgSchema("fitness");

export const programs = fitnessSchema.table("programs", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull(),
  // ... Kit-specific columns
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow(),
}, (table) => [
  index("programs_user_idx").on(table.userId),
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
    "./lib/db/schema/<kit>.ts",
  ],
  schemaFilter: ["public", "diet", "<kit>"],
  // ...
});
```

Then `bun run db:push` creates the new schema's tables.

### 4. Implement the Kit adapter

**File:** `lib/kits/<kit>/adapter.ts`

Use the helpers in `lib/kits/contract.ts` for standardized errors and
ownership checks:

```typescript
import {
  invalidInput,
  notFound,
  unknownResource,
  operationNotSupported,
  ensureOwnership,
  clampLimit,
} from "../contract";
```

Adapter shape:

```typescript
export const <kit>Adapter: KitAdapter = {
  slug: "<kit>",
  resources: RESOURCES,

  async read({ resource, params, userId }) {
    switch (resource) {
      case "<resource>": return read<Resource>(params, userId);
      default: return unknownResource(resource, "<kit>");
    }
  },

  async view({ resource, view, params, userId }) {
    if (resource === "<resource>" && view === "<view>") {
      return view<View>(params, userId);
    }
    return unknownView(view, resource);
  },

  async write({ resource, params, userId }) {
    if (isBulkWrite(params)) {
      const results: unknown[] = [];
      for (const item of params.items) {
        const r = await dispatchSingleWrite(resource, { data: item }, userId);
        if (!r.ok) return r;
        results.push(r.data);
      }
      return { ok: true, data: results };
    }
    return dispatchSingleWrite(resource, params, userId);
  },

  async remove({ resource, params, userId }) {
    switch (resource) {
      case "<removable_resource>": return remove<Resource>(params.id, userId);
      default: return operationNotSupported("remove", resource);
    }
  },
};
```

Key rules:
- Always scope queries by `userId` — the adapter is the last defender.
- Validate write payloads with the Zod schemas declared on the
  resource definition.
- Use `ensureOwnership` for cross-resource references (e.g. inserting
  a child row whose parent must belong to the user).
- Returns a not_found error on ownership-check failure, not
  invalid_input — security-positive default that doesn't leak whether
  the row exists for some other user.

### 5. Define resources

Each resource in `RESOURCES`:

```typescript
{
  name: "programs",
  description: "Top-level training plan...",
  queryableFields: ["slug", "status"],
  filterSchema: ProgramFilterSchema,    // optional, recommended
  readSchema: ProgramReadSchema,         // required
  createSchema: ProgramInsertSchema,     // null = not creatable
  updateSchema: ProgramUpdateSchema,     // null = not updatable
  removable: false,                       // true = removable via remove()
  derived: [ADVANCEMENT_STATE_VIEW],      // optional, array of derived views
  version: 1,
}
```

Schemas can be derived from Drizzle (`drizzle-zod`'s
`createSelectSchema`) or hand-written:

```typescript
// Option A: derive from Drizzle (stays in sync with DB)
const ProgramReadSchema = createSelectSchema(programs);

// Option B: derive then filter (hide internal columns)
const ProgramReadSchema = createSelectSchema(programs).omit({
  internalToken: true,
});

// Option C: hand-write (full control over the public shape)
const ProgramReadSchema = z.object({ id: z.string(), ... });
```

### 6. Register the adapter

**Edit:** `lib/kits/registry.ts`

```typescript
import { <kit>Adapter } from "./<kit>/adapter";

const <KIT>_META: KitMeta = {
  slug: "<kit>",
  name: "<Kit>",
  description: "...",
};

adapters.set(<kit>Adapter.slug, <kit>Adapter);

export const KIT_REGISTRY: Record<string, KitDefinition> = {
  diet: buildDefinition(DIET_META, dietAdapter),
  <kit>: buildDefinition(<KIT>_META, <kit>Adapter),
};
```

After this:
- `list_resources` returns the adapter's resources to agents.
- `read_data`, `view_data`, `write_data`, `remove_data` all dispatch
  to the adapter automatically based on the resource definition.

### 7. Write the Skill file

**File:** `lib/mcp/skills/<kit>.md`

Agent-facing documentation. The markdown is exposed via the
`morel://skills/<kit>` MCP resource, so models read it to learn the
Kit's data shape and idioms.

Structure:
- **Preamble** — what the Kit is, what data it holds, what's *not* in scope
- **Data model** — per-resource structure, key fields, what changes vs. what's append-only
- **Derived views** — for each view, the concrete agent recipe and example call
- **Common task patterns** — multi-step recipes for typical agent workflows
- **Cross-Kit correlations** — what insights require data from other Kits
- **Known limitations** — what the adapter doesn't yet support
- **Permission scopes** — typical grants, including separate `delete` grants where relevant

### 8. Add test infrastructure

**File:** `test/helpers/<kit>-schema-sql.ts`

Hand-write the CREATE TABLE SQL for PGlite testing. Mirrors the
Drizzle schema; keep them in sync.

**File:** `test/helpers/db.ts` — add a `make<Kit>TestDb()` function.

**File:** `lib/kits/<kit>/adapter.test.ts` — adapter tests against
PGlite. At minimum, test:
- Resource discovery (resource names, schema presence, version)
- Each read with cross-user isolation
- Each write (create + update where supported)
- Each derived view, including edge cases the view is meant to handle
- Each remove, including ownership rejection
- Bulk write via `items[]`
- Operations that should return `operation_not_supported`

## The five operations in detail

### `read`

```typescript
read({ resource, params, userId }): Promise<AdapterResult<unknown[]>>
```

`params: ReadParams` carries `date`, `dateRange`, `filter`, `limit`,
`offset`, `orderBy`. Always returns an array — empty when no rows
match.

### `view`

```typescript
view({ resource, view, params, userId }): Promise<AdapterResult<unknown>>
```

Optional method — only required if any resource declares `derived`
views. `params: ViewParams` is just `{filter?: Record<string, unknown>}`
(no pagination — views are snapshots).

### `write` — single create

```typescript
write({
  resource,
  params: { data },
  userId,
}): Promise<AdapterResult<unknown>>
```

`params.id` absent → create. Validate `data` against `createSchema`.

### `write` — single update

```typescript
write({
  resource,
  params: { data, id },
  userId,
}): Promise<AdapterResult<unknown>>
```

`params.id` present → update. Validate `data` against `updateSchema`.
Verify the row belongs to `userId` before updating; return `not_found`
if it doesn't.

### `write` — bulk create

```typescript
write({
  resource,
  params: { items },
  userId,
}): Promise<AdapterResult<unknown[]>>
```

Every item is created (no ids, no updates). Adapter loops over items,
returning the first error if any item fails. Items before the failure
are still inserted — this is at-most-once-per-item semantics, not
transactional. (A future contract version may add transactional bulk
writes; today, treat it as best-effort.)

### `remove`

```typescript
remove({
  resource,
  params: { id },
  userId,
}): Promise<AdapterResult<{ id: string }>>
```

Optional method — only required if any resource has `removable: true`.
Verify ownership before deleting; return `not_found` if the id doesn't
belong to `userId` (don't leak existence).

## Permissions

Three access types: `read`, `write`, `delete`.

- `read` covers `read_data` and `view_data`.
- `write` covers `write_data` (create / update / bulk-create).
- `delete` covers `remove_data`. **A `write` grant does NOT include
  `delete`** — these are separate consent moments.

Roles:
- `reader` — read + view only.
- `analyst` — reader + `save_insight`.
- `writer` — analyst + write + delete.
- `orchestrator` — writer + spawn sub-agents.

Capability checks in `lib/permissions/enforcement.ts` enforce the
role × tool product. Resource-level grants are stored per
`(userId, module, resource, access)`.

## What can the contract NOT enforce?

Some rules can't be expressed as data shape — they're constraints on
the *sequence of writes*. Examples:

- "Don't run more than every other day" (Running Kit RTR protocol)
- "Don't log a meal before the user has set their daily targets"

These belong in the Skill doc as recipes the agent applies, not in the
adapter. The adapter is data-shape; the agent is workflow. Don't try to
push workflow rules into the adapter — you'll either constrain
legitimate writes or watch the rule mutate over time.

If a rule absolutely must be enforced server-side, the adapter can
implement it inside its `write` method (e.g. read prior sessions,
reject if the gap is too small). But these are exceptional, not the
default.

## Summary checklist

- [ ] `lib/db/schema/<kit>.ts` — Drizzle schema in `pgSchema`
- [ ] `lib/db/<kit>.ts` — lazy DB client
- [ ] `drizzle.config.ts` — add schema file + schema name to filter
- [ ] `lib/kits/<kit>/adapter.ts` — read/view?/write/remove? implementations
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
