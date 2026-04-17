# MorelKitSDK (Android)

**Pre-1.0 stub — not a real module yet.**

This directory is scaffolding for the eventual Android Gradle library that
Kits will depend on when contributing native Compose UI for the Morel Platform
Android app.

## Planned shape

```kotlin
import life.morel.kit.MorelKit
import life.morel.kit.KitView

object DailyCheckInKit : MorelKit {
    override val slug = "daily-checkin"

    @KitView("today")
    @Composable
    fun TodayView(context: MorelKitContext) {
        // native Compose UI with access to the Kit's permission-checked
        // read/write API through MorelKitContext
    }
}
```

Expected to expose:
- `MorelKit` interface — the Kotlin equivalent of the `KitAdapter` contract
- `@KitView` — Compose entry-point annotation, analogous to `@Composable`
- `MorelKitContext` — read/write handle backed by the same permission-checked
  API the agent tools use
- App Actions integration for Google Assistant
- Glance helpers for lock-screen / home-screen widgets

Native Kits are build-time-bundled into the Morel Platform Android app (Play
Store policy prohibits downloading executable native code), so this SDK is
only consumed when forking the Platform app itself or contributing a Kit via
PR.

## Status

None of this exists yet. File will be populated once:
1. The TypeScript adapter contract is stable enough to mirror in Kotlin.
2. The declarative UI schema is defined — the Android SDK will default to
   rendering declarative views as Compose, with native `@KitView` as an
   override.
3. The Morel Platform Android app exists and has a release train.
