# @morel-kits/sdk

TypeScript SDK for building Kits.

> **Pre-1.0.** The shape here is the adapter contract plus nothing else. Data
> fetching helpers, UI types for declarative views, and third-party AI surface
> bindings will land as those pieces are designed. Expect breaking changes.

## What's exported today

```ts
import type {
  KitAdapter,
  ReadParams,
  WriteParams,
  ResourceDefinition,
  AdapterResult,
  AdapterError,
  AdapterErrorCode,
} from "@morel-kits/sdk";
```

The `KitAdapter` interface is the contract every Kit implements to translate
generic agent `read` / `write` requests into Kit-specific DB operations. See
[`../../docs/kit-contract.md`](../../docs/kit-contract.md) for how to build one.

## What's coming

- `createDietAdapter(db)` / `createLearningAdapter(db)` factories — currently
  live inline in `morel-platform`; will migrate here once the Drizzle schema
  and DB-client injection are decoupled.
- Declarative view types (`KitView`, `KitViewField`, etc.) for the declarative
  UI tier.
- React hooks for web UI Kits (`useKitRead`, `useKitWrite`) that wrap the
  permission-checked REST API.
- Surface-specific bindings for OpenAI Apps SDK, Claude Artifacts, Gemini
  Canvas — once their contracts stabilize.

## Installing

Not yet published to npm. Consume via git submodule or local file path during
pre-1.0.
