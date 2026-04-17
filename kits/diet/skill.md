# Diet Module Skill

The Diet module tracks food intake, workouts, body measurements, and
nutrition targets for users managing their diet and fitness.

Access this data via the Morel CRUD tools:

- `read_data("diet", <resource>, <params>)` — read
- `write_data("diet", <resource>, <data>)` — write (insert, or update when `id` is provided)
- `list_resources("diet")` — enumerate exposed resources

You need read or write permission on each resource you touch. Check
your current permissions via `get_permission_manifest()` — resources
you don't have access to will appear under `available_to_request`.
Call `request_permission("diet", "<resource>", "<read|write>")` to
prompt the user for access.

Four resources are currently exposed: `food_logs`, `settings`,
`workouts`, and `body_measurements`. See **Known limitations** at the
bottom for resources that exist in the database but are not yet
reachable through the adapter.

## Resource: `food_logs`

Daily food entries with macros. One row represents a single logged
meal, snack, or drink. Each row carries an `items` array so a "meal"
can contain multiple foods.

### Row schema

- `id` (string) — UUID, auto-generated on insert
- `userId` (string) — owner; set by the platform, never pass this yourself
- `loggedAt` (ISO 8601 timestamp, UTC) — when the meal was consumed
- `source` (`"photo" | "text" | "photo+text" | "manual"`) — how the entry was created
- `items` (FoodItem[]) — the foods in this log
- `aiResponse` (object, nullable) — raw AI analysis payload (confidence, reasoning) when source involved AI
- `imageUrl` (string, nullable) — legacy single-photo URL
- `imageUrls` (string[], nullable) — multi-photo URLs
- `suggestions` (string[], nullable) — AI follow-up questions surfaced at log time
- `createdAt` (ISO 8601 timestamp) — row insertion time

### FoodItem shape

`items` is an array of free-form objects. Flourish writes them with
this shape, and agents should follow it:

- `name` (string) — food name, e.g. "chicken breast"
- `portion` (string) — serving description, e.g. "1 cup", "200g", "1 slice"
- `calories` (number) — kcal for the portion
- `protein` (number) — grams
- `carbs` (number) — grams
- `fat` (number) — grams
- `confidence` (`"high" | "medium" | "low"`, optional) — AI confidence
- `corrected` (boolean, optional) — true if the user edited AI macros

The adapter does not validate the inside of `items` beyond "array of
objects" — extra fields pass through.

### Read examples

```
# Today's food
read_data("diet", "food_logs", { date: "2026-04-11" })

# A specific past day
read_data("diet", "food_logs", { date: "2026-04-01" })

# A week (inclusive of both endpoints)
read_data("diet", "food_logs", {
  dateRange: { start: "2026-04-05", end: "2026-04-11" }
})

# Last 10 entries overall
read_data("diet", "food_logs", { limit: 10, orderBy: "desc" })

# Oldest entries first (backfill auditing)
read_data("diet", "food_logs", { orderBy: "asc", limit: 50 })
```

Date params must be `YYYY-MM-DD`. The adapter applies them against the
`logged_at` column from `00:00:00.000Z` to `23:59:59.999Z` (UTC) — see
**Date and timezone handling** for how this interacts with the user's
local day.

Default `limit` is 100. Max `limit` is 1000. `offset` is available for
pagination.

### Write example

```
write_data("diet", "food_logs", {
  data: {
    loggedAt: "2026-04-11T18:30:00Z",
    source: "manual",
    items: [
      {
        name: "chicken breast",
        portion: "200g",
        calories: 330,
        protein: 62,
        carbs: 0,
        fat: 7,
        confidence: "high"
      },
      {
        name: "brown rice",
        portion: "1 cup cooked",
        calories: 215,
        protein: 5,
        carbs: 45,
        fat: 2,
        confidence: "high"
      }
    ]
  }
})
```

Notes:

- `loggedAt` is optional on write; if omitted the adapter uses `new Date()` (now, UTC).
- `source` defaults to `"manual"` if omitted.
- Prefer logging each meal as a separate row with its own `loggedAt`; do not batch a whole day into one row with shifted portions.

## Resource: `settings`

The user's diet targets and unit preferences. This maps to the
`diet_settings` table — one row per user, upserted on the user id.
It always returns exactly one row once the user has any settings, or
zero rows before first write.

### Row schema

- `userId` (string, PK) — owner
- `calorieTarget` (integer) — daily calorie goal, default 2200
- `proteinTarget` (integer) — daily protein goal in grams, default 140
- `timezone` (string) — IANA timezone, default `"America/Chicago"`
- `trainingDayBonus` (integer) — extra calories allowed on workout days, default 200
- `weightUnit` (`"lbs" | "kg"`) — default `"lbs"`
- `measurementUnit` (`"inches" | "cm"`) — default `"inches"`

All fields are non-null with defaults. A fresh user who has never
touched settings will have zero rows until the first `write_data` call
materializes a row.

### Read example

```
read_data("diet", "settings", {})
```

Returns an array. Treat `length === 0` as "user hasn't set targets
yet — fall back to defaults or prompt them".

### Write example (upsert)

```
write_data("diet", "settings", {
  data: {
    calorieTarget: 2400,
    proteinTarget: 160,
    timezone: "America/Los_Angeles"
  }
})
```

Notes:

- Any subset of fields is valid — omitted fields stay unchanged on update, or fall back to defaults on first insert.
- `weightUnit` and `measurementUnit` are enums; invalid values are rejected.
- Writing settings is user-initiated; agents should not silently change targets without confirmation.

## Resource: `workouts`

Logged workout sessions. Each row is one session containing an array
of exercises, each with its own sets or duration.

### Row schema

- `id` (string) — UUID
- `userId` (string) — owner
- `name` (string) — user-provided session name, e.g. "Upper body A"
- `performedAt` (ISO 8601 timestamp, UTC) — when the session occurred
- `durationMinutes` (integer, nullable) — total session length
- `exercises` (WorkoutExercise[]) — exercises performed
- `source` (`"text" | "photo" | "manual"`) — how the entry was created
- `notes` (string, nullable) — free-form session notes
- `createdAt` (ISO 8601 timestamp) — row insertion time

### WorkoutExercise shape

Like `food_logs.items`, `exercises` is free-form JSONB. Follow this shape:

- `name` (string) — e.g. "Bench press"
- `mode` (`"sets" | "duration"`) — which payload to expect
- `sets` (Set[], when `mode === "sets"`)
- `durationSeconds` (integer, when `mode === "duration"`)
- `notes` (string, optional)

### Set shape

- `setNumber` (integer) — 1-indexed
- `reps` (integer)
- `weight` (number, optional) — in the user's `weightUnit`
- `type` (`"working" | "warmup" | "dropset" | "failure"`, optional)
- `rpe` (number, optional) — rating of perceived exertion, 1–10

The adapter does not validate the inside of `exercises`.

### Read examples

```
# Last week's workouts
read_data("diet", "workouts", {
  dateRange: { start: "2026-04-04", end: "2026-04-11" }
})

# Recent workouts (any date)
read_data("diet", "workouts", { limit: 10, orderBy: "desc" })

# Historical crawl
read_data("diet", "workouts", { orderBy: "asc", limit: 100, offset: 0 })
```

Only `dateRange` is supported as a query field on this resource. To
find sessions containing a specific exercise (e.g. "bench press"),
fetch a date range and filter client-side on `exercises[].name`.

### Write example

```
write_data("diet", "workouts", {
  data: {
    name: "Upper body A",
    performedAt: "2026-04-11T17:00:00Z",
    durationMinutes: 55,
    source: "manual",
    exercises: [
      {
        name: "Bench press",
        mode: "sets",
        sets: [
          { setNumber: 1, reps: 8, weight: 185, type: "working" },
          { setNumber: 2, reps: 8, weight: 185, type: "working" },
          { setNumber: 3, reps: 6, weight: 195, type: "working" }
        ]
      },
      {
        name: "Treadmill warmup",
        mode: "duration",
        durationSeconds: 300
      }
    ]
  }
})
```

Notes:

- `performedAt` is optional on write; omitted = now.
- `source` defaults to `"manual"`.
- `name` is required and must be non-empty.
- Weight is in whatever unit the user has configured in `settings.weightUnit`. The adapter does not coerce or convert.

## Resource: `body_measurements`

Weight, body fat, and body circumference readings. Each row is one
scalar measurement of one type. Historical rows keep their original
unit even if the user later changes preferences.

### Row schema

- `id` (string) — UUID
- `userId` (string) — owner
- `type` (`"weight" | "body_fat" | "waist" | "hips" | "chest" | "arms" | "thighs"`)
- `value` (number) — the measurement
- `unit` (string) — free-form unit label, e.g. `"lbs"`, `"kg"`, `"%"`, `"in"`, `"cm"`
- `measuredAt` (ISO 8601 timestamp, UTC) — when the measurement was taken
- `createdAt` (ISO 8601 timestamp) — row insertion time

### Read examples

```
# All weight measurements (any time)
read_data("diet", "body_measurements", { filter: { type: "weight" } })

# Recent weights only (last month)
read_data("diet", "body_measurements", {
  filter: { type: "weight" },
  dateRange: { start: "2026-03-11", end: "2026-04-11" },
  orderBy: "asc"
})

# Any recent measurements (mixed types)
read_data("diet", "body_measurements", { limit: 20, orderBy: "desc" })

# Waist circumference trend
read_data("diet", "body_measurements", {
  filter: { type: "waist" },
  orderBy: "asc"
})
```

Only `filter.type` and `dateRange` are supported. Filters on other
fields are ignored by the adapter.

### Write example

```
write_data("diet", "body_measurements", {
  data: {
    type: "weight",
    value: 181.4,
    unit: "lbs",
    measuredAt: "2026-04-11T07:30:00Z"
  }
})
```

Notes:

- `type` must be one of the enum values above.
- `unit` is a string, not an enum — use the user's preferred unit from `settings`.
- `measuredAt` is optional; omitted = now.

## Common tasks

Concrete composite patterns the agent will be asked for. Each
references only the four exposed resources.

### Daily summary

```
1. Read settings: read_data("diet", "settings", {})
   → capture calorieTarget, proteinTarget, timezone
2. Compute the user's "today" date in their timezone — this is the
   YYYY-MM-DD they think of as today, not the UTC date
3. Read food: read_data("diet", "food_logs", { date: <today> })
4. Flatten items across all logs and sum:
     totalCalories = sum(item.calories for log in logs for item in log.items)
     totalProtein  = sum(item.protein  for log in logs for item in log.items)
     totalCarbs    = sum(item.carbs    for log in logs for item in log.items)
     totalFat      = sum(item.fat      for log in logs for item in log.items)
5. Compare to targets:
     calorieRemaining = calorieTarget - totalCalories
     proteinRemaining = proteinTarget - totalProtein
6. Report: "You've logged X kcal (Y% of Z target) and A g protein
   (B% of C target). You have D kcal remaining."
```

If `food_logs` returns zero rows, say so explicitly — don't infer
from missing data that the user ate nothing.

### Weekly averages

```
1. Read settings for timezone
2. Compute the 7-day window ending today in the user's timezone
3. Read food:
     read_data("diet", "food_logs", {
       dateRange: { start: <6 days ago>, end: <today> }
     })
4. Group rows by local-day (using logged_at converted through
   settings.timezone), NOT by the raw UTC date
5. For each day, sum totals from its items
6. Report:
     - Average daily calories over 7 days
     - Average daily protein over 7 days
     - Number of days with any food logged
     - Comparison to calorie/protein targets
```

A day with zero logs should count as a zero-calorie day or be
excluded, depending on what the user asks. Clarify if ambiguous.

### Workout progression for a specific exercise

The adapter has no field-level query for exercises, so this is a
client-side filter over a date range:

```
1. Pick a lookback window (e.g. last 60 days)
2. Read workouts:
     read_data("diet", "workouts", {
       dateRange: { start: <60 days ago>, end: <today> },
       orderBy: "asc",
       limit: 200
     })
3. For each workout, scan exercises[] for a match on `name`
   (case-insensitive, fuzzy if needed)
4. For each match, compute the "top set" — usually max(weight * reps),
   or highest weight at ≥ N reps
5. Compare first match to last match to summarize progression
6. Report: "Your bench press has progressed from 3x8 @ 155 lbs on
   <date> to 3x8 @ 185 lbs on <date> over N sessions."
```

### Weight trend

```
1. Read weight history:
     read_data("diet", "body_measurements", {
       filter: { type: "weight" },
       orderBy: "asc",
       limit: 500
     })
2. Compute a 7-day rolling average across the series
3. Describe the trend direction:
     - Latest value vs 7-day average vs 30-day average
     - Net change over the last 7 / 30 / 90 days
4. Flag outliers (e.g. single-day spikes of > 2% that don't persist)
5. Report with the user's preferred `weightUnit` if all rows match,
   or with each row's own unit if units are mixed
```

### Did the user eat over / under their target this week?

```
1. Read settings → calorieTarget, timezone
2. Read last 7 days of food
3. Group by local day (in settings.timezone)
4. For each day, compute over/under: totalCalories - calorieTarget
5. Report days over, days under, net cumulative delta
```

## Date and timezone handling

- Timestamps (`logged_at`, `performed_at`, `measured_at`, `created_at`) are stored as UTC in Postgres.
- The user's local timezone lives in `diet_settings.timezone` (IANA, e.g. `"America/Chicago"`).
- The adapter's `date` and `dateRange` filters are interpreted as **UTC** date boundaries: `date: "2026-04-11"` matches rows with `loggedAt` between `2026-04-11T00:00:00.000Z` and `2026-04-11T23:59:59.999Z`.
- For users in negative UTC offsets, this means food logged at 11 PM local on April 10 may appear under the UTC date April 11. For short date-range queries this is usually fine; for single-day queries it can miss edge-of-day entries.
- When the user asks "what did I eat today", compute their local day first, then widen the query by one day on each side and filter client-side by converting each row's `loggedAt` through the user's timezone.
- When writing, pass ISO 8601 UTC strings (`new Date().toISOString()`) — the adapter will parse them.
- If the user doesn't yet have a `diet_settings` row, fall back to the default `"America/Chicago"` timezone or ask them to set one.

## Cross-module correlations

Diet data becomes much more useful when combined with data from other
Morel modules. Each pattern below requires permissions on both sides
— always start with `get_permission_manifest()` and call
`request_permission(...)` for anything missing.

### Restaurant spending vs. diet adherence

```
1. Check permissions:
     get_permission_manifest()
   Need: diet.food_logs:read + finance.transactions:read
   If finance is missing, call:
     request_permission("finance", "transactions", "read")
2. Read food logs for the date range:
     read_data("diet", "food_logs", {
       dateRange: { start: <4 weeks ago>, end: <today> }
     })
3. Read finance transactions filtered to dining category:
     read_data("finance", "transactions", {
       dateRange: { start: <4 weeks ago>, end: <today> },
       filter: { category: "dining" }
     })
4. Group both by week
5. For each week, compute:
     - days with any food log
     - dining spend total
     - dining transaction count
6. Look for patterns:
     - Weeks with low logging frequency often have higher dining spend
     - Specific merchants correlate with high-calorie days
7. Save the finding:
     save_insight(
       title = "Dining spend correlates with skipped food logging",
       body  = "Over the last 4 weeks, weeks where you logged < 4
                days had 47% higher dining spend on average.",
       sources = ["diet.food_logs", "finance.transactions"]
     )
```

### Fitness spend vs. workout frequency

```
1. Need: diet.workouts:read + finance.transactions:read
2. Read workouts for the last 3 months
3. Read finance transactions filtered to gym/fitness categories
4. Compute workouts-per-month and $/workout
5. If spend is high but workout frequency is low, surface the insight
```

### Sleep vs. workout performance (when a sleep module exists)

Treat this as a template for future modules — pull sleep hours for
the night before each workout, correlate with workout top-set weight
or session duration, and save the finding.

## Known limitations

- **No full-text search** on food names, meal descriptions, or workout notes. Fetch rows for a date range and filter client-side.
- **No field-level exercise queries.** To find workouts containing a specific exercise, pull a window and scan `exercises[].name` in memory.
- **`food_logs` only supports `date` and `dateRange`.** Filtering by source, meal type, or calorie threshold requires client-side filtering after the read.
- **Write is insert-only in practice.** The adapter contract allows `id` for updates, but the diet adapter currently only performs inserts (and the settings upsert). Treat writes as append-only logs unless updating settings.
- **Date ranges are interpreted as UTC**, not user-local — see **Date and timezone handling**. Single-day queries on users in non-UTC timezones may drop edge-of-day entries.
- **`date` and `dateRange` are inclusive of both endpoints.** `{ start: "2026-04-01", end: "2026-04-11" }` covers 11 days.
- **`limit` is capped at 1000**, default 100. Large historical crawls must paginate via `offset`.
- **Deferred resources** (exist in the database but are not yet reachable through the adapter):
  - `food_memories` — learned food patterns
  - `workout_memories` — learned workout patterns
  - `exercises` — exercise library (built-in + user-custom)
  - `activities` — unified cardio / workout / general activity records
  - `meal_plans` + `planned_entries` — meal plan templates
  - `workout_templates` — reusable workout blueprints
  - `scheduled_workouts` — calendar schedule
  - `progress_photos` — progress photo history
  These will be added incrementally. If a user asks about them, acknowledge they exist but are not yet available via the agent surface.
- **No row deletion.** There is no `delete_data` tool in the adapter. Undoing a mistaken log requires user action in the Flourish UI.

## Permission scopes

Typical grants an agent requests on the diet module:

- `diet.food_logs:read` — summarize, analyze, or report on food intake
- `diet.food_logs:write` — log food on the user's behalf
- `diet.settings:read` — read calorie/protein targets and timezone
- `diet.settings:write` — update targets (rare; user-initiated)
- `diet.workouts:read` — summarize training
- `diet.workouts:write` — log workouts on the user's behalf
- `diet.body_measurements:read` — weight/body composition trends
- `diet.body_measurements:write` — record a new measurement

Common cross-module pairings:

- `diet.food_logs:read + finance.transactions:read` — dining vs. diet correlation
- `diet.workouts:read + finance.transactions:read` — fitness spend analysis
- `diet.body_measurements:read + diet.food_logs:read` — weight trend vs. caloric intake

Always request the minimum scope needed. Prefer `:read` unless the
user has explicitly asked you to log something.
