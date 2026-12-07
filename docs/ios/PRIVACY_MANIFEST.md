# iOS Privacy Manifest (`PrivacyInfo.xcprivacy`)

**Directory**: `ios/PawseStudent/`

## Overview

Apple requires every app submitted to App Store Connect to ship a privacy
manifest (`PrivacyInfo.xcprivacy`) that declares:

1. **Required-reason API usage** (`NSPrivacyAccessedAPITypes`): for a fixed set
   of APIs Apple considers fingerprinting-capable, each category the binary
   calls must be declared with an approved reason code. Undeclared usage
   triggers the `ITMS-91053: Missing API declaration` warning and, increasingly,
   rejection. This check runs **per binary** (the app and each app extension).
2. **Tracking** (`NSPrivacyTracking`, `NSPrivacyTrackingDomains`): whether the
   bundle tracks users under Apple's definition (linking data with third-party
   data for advertising, or sharing it with data brokers).
3. **Collected data types** (`NSPrivacyCollectedDataTypes`): feeds Xcode's
   privacy report; the authoritative disclosure is the App Store Connect privacy
   nutrition label.

The declarations below come from an audit of the source code, not from
assumptions. A manifest that over- or mis-declares is worse than none, so each
declaration is tied to concrete code.

## What the audit found

Every Swift target was searched for all five required-reason API categories and
for tracking APIs:

| Required-reason category | Used by Pawse? | Evidence |
|---|---|---|
| **User Defaults** (`NSPrivacyAccessedAPICategoryUserDefaults`) | Yes | `UserDefaults.standard` and the App Group suite `group.com.LockInApp.DeviceActivityMonitor` |
| File Timestamp | No | No `modificationDate` / `creationDate` / `attributesOfItem` / `URLResourceValues` reads |
| System Boot Time | No | No `systemUptime` / `mach_absolute_time` / `mach_continuous_time` |
| Disk Space | No | No `volumeAvailableCapacity` / `systemFreeSize` |
| Active Keyboards | No | No `activeInputModes` / `UITextInputMode` |
| **Tracking** (ATT / IDFA) | No | No `AppTrackingTransparency`, `ATTrackingManager`, `advertisingIdentifier` or ad SDKs, so `NSPrivacyTracking = false` |

**User Defaults is the only required-reason API Pawse uses.** A minimal manifest
is therefore also a complete one; padding it with unused categories would itself
be inaccurate.

### Approved reason codes used

| Code | Meaning | Where it applies |
|---|---|---|
| `CA92.1` | Access user defaults readable and writable **only by the app itself** (`UserDefaults.standard`). | **Main app only**: 10 files use `UserDefaults.standard` or `@AppStorage`. |
| `1C8F.1` | Access user defaults shared within the app's **App Group** (`UserDefaults(suiteName:)`). | **The app and all 5 extensions that use UserDefaults**: the App Group suite is how the app hands policy and state to its extensions. |

Reason codes **ruled out**:
- `AC6B.1` (read the MDM `com.apple.configuration.managed` managed-app-config
  key): Pawse does not read managed app configuration; no match in source.
- `C56D.1` (third-party SDK wrapping UserDefaults): Pawse is the first-party
  app, not an SDK.

## Per-target manifests

Each binary that uses a required-reason API carries its own manifest, because
the check is per binary. The project uses Xcode 16 file-system-synchronized
groups, so each file is included by placing it in the target's folder, with no
`project.pbxproj` changes.

| Target | Manifest path | Declared reasons |
|---|---|---|
| PawseStudent (app) | `PawseStudent/PrivacyInfo.xcprivacy` | `CA92.1`, `1C8F.1` |
| PawseMonitor (DeviceActivityMonitor) | `PawseMonitor/PrivacyInfo.xcprivacy` | `1C8F.1` |
| PawseShieldConfig (ShieldConfiguration) | `PawseShieldConfig/PrivacyInfo.xcprivacy` | `1C8F.1` |
| PawseShieldAction (ShieldAction) | `PawseShieldAction/PrivacyInfo.xcprivacy` | `1C8F.1` |
| PawseNotificationService (UNNotificationServiceExtension) | `PawseNotificationService/PrivacyInfo.xcprivacy` | `1C8F.1` |
| PawseWidgetExtension (WidgetKit / Control Center) | `PawseWidget/PrivacyInfo.xcprivacy` | `1C8F.1` |
| PawseLiveActivityExtension | *(none, intentionally)* | Uses no required-reason API |

`PawseLiveActivityExtension` uses no required-reason API and no tracking, so
under Apple's rules it does not need a manifest, and none was added that would
assert declarations without a basis.

## Third-party SDKs

The only third-party dependency is **`keychain-swift`** (Swift Package Manager,
v24.0.0), a thin wrapper over the Keychain (`SecItem*`) APIs. Keychain APIs are
not on Apple's required-reason list, so this package does not trigger
`ITMS-91053`. A privacy manifest for a third-party package is the vendor's to
ship, so none was added for it.

## Verification

An unsigned Release build for generic iOS (Xcode 27.1, `CODE_SIGNING_ALLOWED=NO`)
on 2026-12-07 succeeded, and each manifest is present at the correct bundle root
with the declared reasons:

- `PawseStudent.app/PrivacyInfo.xcprivacy`: `CA92.1`, `1C8F.1`; `NSPrivacyTracking` false
- `PawseStudent.app/PlugIns/<extension>.appex/PrivacyInfo.xcprivacy`: `1C8F.1` for
  Monitor, ShieldConfig, ShieldAction, NotificationService and WidgetExtension
- `PawseLiveActivityExtension.appex`: no manifest, as intended

## Still open before an App Store submission

1. **`NSPrivacyCollectedDataTypes` is not declared.** Pawse does collect data
   (device information, an on-campus flag derived from location, the student's
   name). Classifying it in Apple's data-type taxonomy, including whether each
   item is linked to identity, has to match the App Store Connect privacy
   nutrition label, so the two belong together.
2. **A stale `packet-tunnel-provider` entitlement** remains from the removed
   VPN-based compliance design and should be removed before submission.
3. **`aps-environment` is `development`** in the checked-in entitlements; a
   release build needs `production` for push notifications.
4. **No submission tooling** exists (`ExportOptions.plist`, fastlane, release
   notes).
