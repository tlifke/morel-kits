# morel-kits

Open-source Kit registry for the [Morel Platform](https://morel.life).

A **Kit** is a pluggable unit of functionality: a typed data contract plus an
agent-facing Skill plus (eventually) UI artifacts for web, iOS, Android, and
third-party AI surfaces like OpenAI Apps SDK, Claude Artifacts, and Gemini
Canvas. Kits compose — **Extension Kits** build on **Foundational Kits** the
way an app builds on an operating system.

> **Status: pre-1.0.** Contracts are unstable. Expect breaking changes. This
> repository exists to make the design process visible and to give the eventual
> v1.0 something real to be extracted from.

## Repository layout

```
morel-kits/
├── kits/
│   ├── diet/                 # Foundational — food logs, workouts, measurements
│   ├── learning/             # Foundational — subjects, modules, sessions
│   └── mech-interp-tutor/    # Extension Kit (extends learning)
├── sdk/
│   ├── web/                  # TypeScript — adapter contract + types
│   ├── ios/                  # Swift Package — pre-1.0 stub
│   └── android/              # Gradle module — pre-1.0 stub
└── docs/
    └── kit-contract.md       # How to build a new Kit
```

## What's here today vs. what's coming

| Area | Status | Notes |
|---|---|---|
| Agent-facing Skill docs | ✅ Here | `kits/*/skill.md` |
| Kit manifests | ✅ Here | `kits/*/kit.yaml` |
| TypeScript adapter contract | ✅ Here | `sdk/web/src/adapter.ts` |
| Reference Extension Kit | ✅ Here | `kits/mech-interp-tutor/` |
| TypeScript adapter *implementations* for diet + learning | 🚧 Still in morel-platform | Migration requires decoupling Drizzle schemas and DB client injection. Tracked as follow-up work. |
| Declarative UI schema | 🚧 Planned | See [issue #TBD](./docs/kit-contract.md) |
| Web UI bundles | 🚧 Planned | Sandboxed WebView / iframe host runtime |
| iOS Swift Package (`MorelKitSDK`) | 🚧 Stub | Contract is not stable |
| Android Gradle module (`MorelKitSDK`) | 🚧 Stub | Contract is not stable |
| Third-party AI surface bindings (OpenAI Apps SDK, Claude, Gemini) | 🚧 Planned | The MCP layer is already host-agnostic |

## The model

- **Data contract.** A Kit owns a Postgres schema and implements a `KitAdapter`
  that translates generic `read` / `write` requests into typed queries. The
  platform enforces permissions before calls ever reach the adapter.
- **Skill.** A `skill.md` document describes the Kit to agents (Claude, etc.).
  References and seed data live next to it.
- **Surfaces.** A Kit optionally ships UI artifacts for each target surface
  (web, iOS, Android, AI chat hosts). Each surface picks the richest artifact
  it can render; missing artifacts fall back to a declarative spec rendered
  natively.
- **Extension.** Extension Kits declare `extends: [<foundational-kit>]` and
  seed data into their parent. See [`kits/mech-interp-tutor/kit.yaml`](./kits/mech-interp-tutor/kit.yaml).

## Contributing

We're not accepting external contributions yet — the contracts aren't stable
and there's no review process. Watch the repo or star it if you want to hear
when that changes.

## License

[Apache 2.0](./LICENSE) — explicit patent grant, aligns with Swift / Android
ecosystems.
