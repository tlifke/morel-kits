# MorelKitSDK (iOS)

**Pre-1.0 stub — not a real package yet.**

This directory is scaffolding for the eventual iOS Swift Package that Kits
will link against when contributing native UI for the Morel Platform iOS app.

## Planned shape

```swift
import MorelKitSDK

struct DailyCheckInKit: MorelKit {
    static let slug = "daily-checkin"

    @KitView("today")
    static var todayView: some View {
        // native SwiftUI view with access to the Kit's permission-checked
        // read/write API through the injected MorelKitContext
    }
}
```

Expected to expose:
- `MorelKit` protocol — the Swift equivalent of the `KitAdapter` contract
- `KitView` — SwiftUI entry-point macro, analogous to `@App` / `@Widget`
- `MorelKitContext` — read/write handle backed by the same permission-checked
  API the agent tools use
- App Intents integration for Siri / Spotlight / Shortcuts
- WidgetKit helpers for lock-screen / home-screen widgets

Native Kits are build-time-bundled into the Morel Platform iOS app (App Store
policy prohibits downloading executable native code), so this SDK is only
consumed when forking the Platform app itself or contributing a Kit via PR.

## Status

None of this exists yet. File will be populated once:
1. The TypeScript adapter contract is stable enough to mirror in Swift.
2. The declarative UI schema is defined — the Swift SDK will default to
   rendering declarative views, with native `KitView` as an override.
3. The Morel Platform iOS app exists and has a release train.
