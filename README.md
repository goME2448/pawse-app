# Pawse

Pawse was a system for keeping K-12 students off their phones during class without
taking the phones away. A student installed the Pawse app on their own iPhone or
Android phone and enrolled it with a code from their school. From then on, the
school's bell schedule decided when distracting apps were blocked: during class
periods the phone's restrictions switched on, and between periods, at lunch, off
campus and after school they switched off again. On iPhone the blocking uses Apple's
Screen Time APIs (the Family Controls, Managed Settings and Device Activity
frameworks). Teachers and administrators ran everything from a web portal, and a
compliance system told them when a phone had stopped reporting or had its
restrictions turned off. Keeping a student reachable in an emergency was a design
constraint throughout (see decision 7 for exactly what the code guarantees).

**Pawse is discontinued.** It was never released on the App Store or Google Play and
has no users. This repository is a public copy of its code, without its private history.

## Contents

- [The components](#the-components)
- [Design decisions](#design-decisions)
- [Security](#security)
- [What was finished and what wasn't](#what-was-finished-and-what-wasnt)
- [Running the tests and builds](#running-the-tests-and-builds)
- [Designs](#designs)
- [Names in the code](#names-in-the-code)

## The components

| Component | Folder | Stack | Size |
|---|---|---|---|
| **Backend API** | `backend/` | Node.js, Express 5, MongoDB with Mongoose 8, JWT auth, Jest and Supertest | 190 HTTP endpoints in 33 route modules, 25 data models; about 31,000 lines of source and 17,000 of tests |
| **Teacher and admin portal** | `portal/` | React 19, Vite, Ant Design, Zustand, TanStack Query | 59 source files, about 19,000 lines |
| **Marketing website** | `website/` | React 19, Vite, Tailwind CSS, Framer Motion | 15 source files, about 1,600 lines |
| **iOS app** | `ios/PawseStudent/` | Swift, SwiftUI; Family Controls, Managed Settings, Device Activity, App Attest, WidgetKit | The app plus 6 extensions; 88 Swift files, about 24,000 lines |
| **Android app** | `android/` | Kotlin, Jetpack Compose, Hilt, Room, Retrofit, WorkManager, Firebase Cloud Messaging | 77 Kotlin files, about 13,000 lines |

Line counts include comments and blank lines (the code is heavily documented), so
they measure size, not effort.

The iOS app is one main app and six app extensions, each a separate process that
iOS starts on its own schedule:

- **PawseMonitor** (Device Activity monitor): iOS wakes it at the start and end of
  each scheduled class period, and every 15 minutes inside one, to apply or lift
  restrictions and record the phone's permission state.
- **PawseShieldConfig** and **PawseShieldAction**: draw the screen that covers a
  blocked app, and handle its buttons.
- **PawseNotificationService**: runs when a compliance push notification arrives,
  even if the student has force-quit the app, and reports back to the server.
- **PawseWidget**: home-screen and Control Center widgets.
- **PawseLiveActivity**: a lock-screen Live Activity, built but switched off (see
  [what wasn't finished](#what-was-finished-and-what-wasnt)).

```mermaid
flowchart LR
    subgraph School staff
        PORTAL["Portal<br/>React web app"]
    end
    subgraph Student phones
        IOS["iOS app<br/>Screen Time shields<br/>+ 6 extensions"]
        AND["Android app<br/>accessibility service<br/>+ blocker screen"]
    end
    WEB["Marketing website<br/>React"]
    API["Backend API<br/>Node.js + Express"]
    DB[("MongoDB")]
    EDLINK["EdLink<br/>school roster systems"]
    APNS["Apple Push<br/>Notification service"]
    FCM["Firebase Cloud<br/>Messaging"]
    SES["Amazon SES<br/>email"]

    PORTAL -->|"REST, JWT"| API
    WEB -->|"contact form"| API
    IOS -->|"policy sync, heartbeats"| API
    AND -->|"policy sync, heartbeats"| API
    PORTAL -.->|"printed setup QR codes"| IOS
    PORTAL -.->|"printed setup QR codes"| AND
    API --> DB
    API -->|"roster sync"| EDLINK
    API -->|"compliance pings, policy updates"| APNS --> IOS
    API -->|"compliance pings, policy updates"| FCM --> AND
    API -->|"sign-in codes, invites"| SES
```

The backend is the only component that holds data. The portal and both phone apps
talk to it over REST with JWT bearer tokens. It reaches the phones through Apple's
and Google's push services, imports school rosters from EdLink, and sends email
through Amazon SES. Background jobs (the compliance sweep, roster sync) run inside the
API process on timers.

## Design decisions

The code in this repository is the source of truth for every decision below: each
one is described as it is built. The reasons come from what was written down while
building it (commit messages, code comments and design notes). Where no reason was
recorded, the entry describes the trade-off the choice makes and does not guess at a
motive. Twelve decisions are here; [docs/DECISIONS.md](docs/DECISIONS.md) has more
(escalation rules, geofencing, the data-protection choices for names, testing,
background jobs and others).

### 1. Screen Time on the student's own phone, not device management

**Problem.** Schools that restrict phones usually do it with device management (MDM),
which needs school-owned or supervised devices. Pawse's students used their own
phones.

**Choice.** The student grants Pawse Screen Time authorization on their own phone
during setup, using Family Controls' `.individual` mode, which lets an app restrict
the phone of the person using it. There is no management profile and no supervision
step. The app needs Apple's Family Controls entitlement.

**Over.** The record holds no written comparison with MDM, so only the trade-off is
stated here.

**Trade-off.** It works on any personal iPhone with no school IT setup. In exchange
the student keeps control of their phone: they can revoke the authorization in
Settings, and iOS then removes every restriction at once. That single fact shapes
most of the system: Pawse cannot rely on prevention alone, so it has to notice when
restrictions disappear (decision 4). Screen Time also never tells an app which apps
are installed, which drives decision 2.

*Code:* `ios/PawseStudent/PawseStudent/Core/Services/FamilyControls/RestrictionService.swift`,
`.../Features/Setup/ViewModel/SetupViewModel.swift`.

### 2. Students identify their own apps, because Screen Time hides them

**Problem.** For privacy, Screen Time's app picker hands the app opaque tokens, never
app names or bundle IDs. Schools write policies in plain terms ("block social media
and Messages, allow Calculator"), and the server cannot turn those words into tokens.

**Choice.** A guided step in setup has the student map each item. The student picks
what they believe is, say, Messages; the app shields only that token in a throwaway
restriction store; the student opens the app; and the shield extension, which iOS
does let see the real app, checks it against the expected item and shows either
"You found it!" or "Nope, wrong one". Confirmed tokens are saved per item, so the
server only ever sends keys like `"Social"` or `"Messages"` and the phone translates
them. Nine app categories, Safari, Messages, Camera, Calculator and the student's
music apps are mapped this way.

**Over.** No alternative design is recorded. The history shows how hard this one was
to reach: first finding a way to obtain tokens for every app (picking whole
categories), then building the category mapping (described at the time as the
largest roadblock so far), then learning to allow specific apps inside a blocked
category.

**Trade-off.** Setup is longer and depends on the student's cooperation, and the
verification loads iOS's Screen Time system process (a code comment moves the
location-permission request earlier "to avoid daemon overload from shield
verification"; a 90-second timeout resets a stuck attempt). In return, policies are
human-readable on the server and the phone never needs a list of installed apps.

*Code:* `SetupViewModel.swift`, `ios/PawseStudent/PawseShieldConfig/`,
`ios/PawseStudent/PawseShieldAction/`, `.../Core/Models/PolicyRules.swift`.

### 3. The server decides the rules; the phone schedules them in advance

**Problem.** The rules for any given minute depend on the bell schedule, the student's
classes, teacher exceptions, accessibility accommodations and school-wide overrides.
Restrictions also have to switch at period boundaries even if the student never
opens the app.

**Choice.** The backend resolves each student's rules for every period of the day in
a fixed priority order: outside school hours, non-instructional periods (lunch,
passing time) and emergency overrides allow everything; then teacher and class-wide
exceptions; then the base policy, which comes from the teacher's policy for that
class, else the class's, else the period's. Accommodations can only add allowed apps,
or, for a full exemption, lift restrictions altogether. The phone fetches the whole day, caches it where its
extensions can read it, and registers one Device Activity schedule per restricted
period. iOS wakes the monitor extension at each boundary, and it applies or lifts the
shields itself, moving straight to the next period's rules when classes are
back-to-back so the shields do not flicker off.

**Over.** No alternative is recorded.

**Trade-off.** Once a day's schedule is registered, enforcement keeps working for the
rest of that day when the app is closed and the phone is offline, since iOS, not Pawse,
triggers each change. A change on the server reaches a phone only at its next sync. The
server pushes a sync request each school morning, when a teacher grants or revokes an
exception, when one expires and when an emergency override changes; other edits, such
as a changed policy, wait until one of those or until the phone syncs on its own (on
iPhone when the app opens or the student arrives on campus; on Android also at every
period change).

*Code:* `backend/routes/policyRoutes.js` (the priority list),
`ios/.../Core/Utilities/PolicyEngine.swift`, `ios/PawseStudent/PawseMonitor/PawseMonitor.swift`.

### 4. Detect and report, in three tiers that survive a force-quit

**Problem.** Because a student can turn restrictions off (decision 1), the school
needs to know when a phone has stopped enforcing, including when the app has been
force-quit, which stops most background work on iOS.

**Choice.** Three independent reporting paths, after an April 2026 redesign:

1. **Checkpoints.** Inside each class period, iOS wakes the monitor extension every
   15 minutes (the shortest interval Device Activity allows) to record Screen Time,
   notification and location permission state.
2. **Push-triggered reports.** Every 5 minutes during class, the server sends a
   passive alert push (no banner or sound) to students whose app has not reported
   from the foreground recently. iOS runs the notification-service extension for it even when the app
   has been force-quit, and the extension posts the latest checkpoint data back. A
   code comment sums it up: "The push IS the ping, the POST IS the pong."
3. **Foreground reports.** The app reports on launch, on returning to the
   foreground, on permission changes and on location updates.

If the last checkpoint is more than 20 minutes old, the server marks the student
Unverified. A phone that goes silent in class is shown to the teacher as Unresponsive
after 10 to 15 minutes, and the teacher is alerted after the fourth consecutive missed
check. A silent phone that last reported being off campus counts as absent, not as
circumventing.

**Over.** The redesign removed three earlier mechanisms, with reasons recorded in its
design notes: a VPN-tunnel extension (its heartbeat kept reporting cached values
after a force-quit, which "actively masks problems", its DNS checks never fired, and
its energy cost was "disproportionate to its compliance value"); silent pushes as the
compliance ping (iOS throttles them to about two or three an hour, suppresses them in Low Power Mode and
does not deliver them to force-quit apps); and background app refresh ("best effort",
not reliable for detection).

**Trade-off.** Detection is not instant: depending on what the student turns off, it
takes from a few minutes to about 25 minutes, and the teacher alert for a silent phone
comes after 25 to 30 minutes. It also costs a push every 5 minutes per
unconfirmed student during class. A July 2026 audit of this subsystem found that the
force-quit tier had never worked (every report it sent had failed with a server error
since it shipped) and that escalation could not fire during class; both were fixed, with tests written against each defect first (see
[docs/DECISIONS.md](docs/DECISIONS.md#the-compliance-audit-and-its-test-instrument)).

*Code:* `ios/PawseStudent/PawseNotificationService/`, `PawseMonitor.swift`,
`backend/jobs/complianceJobs.js`, `backend/routes/complianceRoutes.js`.

### 5. Android detects and reports; it cannot prevent

**Problem.** Android has no counterpart to Screen Time that an ordinary app can use to
block other apps.

**Choice.** An accessibility service watches which app comes to the foreground; when
it is a blocked one, the service opens a full-screen "PAWSED" screen over it, and
back goes to the home screen. A notification listener cancels notifications from
blocked apps. Settings, the app stores, package installers and file managers are added
to the block list; code comments give the reason: it stops a student from switching the
service off or installing a way around it. A comment says this applies throughout school
hours, including lunch and passing time, but as built the service blocks nothing outside
an enforced class period, so those gaps are open.
Turning the accessibility service off, while the app's background service is running,
triggers an immediate report, and the server marks the student Non-Compliant.

**Over.** The pre-build plan states the reasoning: Android offers "no OS-level app
blocking API available to third-party developers", so "the security model shifts from
'prevent the bypass' to 'detect and report the bypass immediately.'" The plan's
device-admin uninstall protection was never built.

**Trade-off.** The blocked app opens for a moment before it is covered. Force-stopping
or uninstalling the app is not prevented; the server only notices the silence. A
faked GPS location is reported but still honored on the phone. iOS and Android are not
equivalent: iOS prevents, Android detects.

*Code:* `android/app/src/main/java/com/pawseapp/student/service/AppBlockerAccessibilityService.kt`,
`.../data/repository/PolicySyncManager.kt`, `.../service/NotificationSuppressionService.kt`.

### 6. Deleting the app is blocked during school hours only

**Problem.** Deleting the app removes every restriction with it.

**Choice.** On iOS, app removal is locked (`denyAppRemoval`) from the start to the end
of school hours, whether or not the student is on campus; outside school hours
deletion is allowed. A job sends a push to every enrolled phone before school starts,
and a phone whose push token has been invalidated is marked as having deleted the app.
Android has no equivalent lock; it means to block Settings and the app stores over the
same window, but as built does so only during enforced class periods (decision 5).

**Over.** An earlier version locked removal around the clock, which, as the commit that
removed it put it, "prevented removal of ALL apps". The design note for the
replacement explains why the lock ignores location: no walking to the edge of campus
to delete and walking back, no race between geofence changes and the lock, and field
trips stay covered.

**Trade-off.** Overnight deletion is caught only when school starts, and only by an
invalidated push token. Deletion surfaces as a status in the portal, deliberately
without notifications or emails, to avoid alert fatigue.

*Code:* `PolicyEngine.swift` (school-hours activity), `backend/jobs/complianceJobs.js`
(morning check), `backend/services/pushNotificationService.js`.

### 7. Emergency communication: what the code does and does not guarantee

**Problem.** A school cannot cut a student off from help.

**Choice.**
- **iPhone:** the Phone app is not one of the items students map (decision 2), so
  Pawse never holds a token for it and cannot block it; emergency calls and SOS are
  never touched. Messages *is* mappable, and two of the four built-in policy templates
  block it during class, with teacher exceptions as the recorded release valve (a
  template note reads "Teachers can grant exceptions for Safari (research), Messages
  (emergencies), or Music as needed").
- **Android:** dialers, contacts, the emergency app and the system UI are on a
  hard-coded list the blocker never touches. Notifications from the dialer and SMS apps
  are never suppressed, but an SMS app itself can be blocked if a school's policy lists
  Messages.
- **Everywhere:** a teacher or administrator can switch on a school-wide emergency
  override. The server sends every student a time-sensitive notification and a
  background sync request. An app that receives the notification itself clears every
  restriction at once with no network call; otherwise restrictions lift when the sync
  request (or the student opening the app) brings the phone the new rules.

**Over.** No alternative is recorded.

**Trade-off.** Calling always works; texting during class depends on the school's
policy and on teachers. The iOS setup screen says "Emergency calls & texts always
work", which overstates what the default policies do for texts.

*Code:* `backend/services/policyTemplates.js`, `AppBlockerAccessibilityService.kt`,
`NotificationSuppressionService.kt`, `ios/PawseStudent/PawseStudent/PawseStudentApp.swift`
(override push).

### 8. A data model shaped by school schedules, in MongoDB

**Problem.** Schools differ: eight-period days, block schedules that rotate A/B days,
early-release days, assemblies. Classes, students and teachers arrive from school
roster systems in their own shapes.

**Choice.** MongoDB through Mongoose. A `School` holds its time zone, hours, geofence
and limits on teacher powers. `Period` defines the bell schedule, with a `day_type`
for rotating block schedules; `Calendar` is a school year and `Day` a specific date
with its own type (A day, early release, half day). `Course`, `Session` (term),
`ClassInstance` and `Enrollment` mirror the roster system's entities. Policies attach
at three levels (period, class, teacher), teacher exceptions are time-boxed, and
`StudentAccommodation` (for IEP and 504 plans) has no block rules at all, only allowed
apps, so an accommodation can never restrict a student; the model's comment says this
"prevents abuse". Templates seed common schedules (8-, 7- and 6-period days, 4x4 block,
A/B block).

**Over.** No reason for MongoDB is recorded.

**Trade-off.** Tenant isolation lives in application code, not the database: 18 of the
25 models carry a `school_id`; the other 7 sit above the school (districts), hold global
reference data, or hang off a record that has one (a user, a class or a device
enrollment). Every route has to check the school itself. A December 2026 security review found several
routes where that check was missing (see [Security](#security)).

*Code:* `backend/models/`, `backend/services/periodTemplates.js`,
`backend/services/policyTemplates.js`.

### 9. Rosters from EdLink, synced per district, outside school hours

**Problem.** Schools keep students, teachers and classes in a student information
system, and there are dozens of different ones.

**Choice.** Pawse integrates once, with EdLink, a service that brokers at least 37 of
them (PowerSchool, Skyward, Infinite Campus and others). The sync imports schools,
people, courses, terms, classes and enrollments, plus bell periods and calendars from
the minority of providers that expose them (7 of 37 for periods, 8 for calendars, per
the service's notes); other schools build those in the portal from templates. Students
come from the roster (an administrator API can also add one by hand, though the portal has
no screen for it): enrollment matches a pre-populated roster, and there is no self-signup. A background job syncs each integration on its own interval, but only
outside school hours, "to avoid disruption".

**Over.** The integration began on EdLink's TypeScript SDK and moved to direct HTTP
calls with a pagination helper. In March 2026 it moved from one integration per school
to one per district, "allowing for multiple schools in one district to be integrated".

**Trade-off.** One integration covers many systems, at the cost of depending on a broker
and on its providers' data quality. The admin-initiated OAuth connection flow was
disabled and its endpoints now answer 410 Gone, so connecting a district needs
developer tooling.

*Code:* `backend/services/edLinkService.js`, `backend/jobs/edlinkSyncJobs.js`,
`backend/models/EdLinkIntegration.js`.

### 10. Staff sign in with a password, an emailed code and optional passkeys

**Problem.** Staff accounts can unlock every phone in a school, so they need more than
a password.

**Choice.** A password (bcrypt), then a 6-digit code sent by email, valid 10 minutes
with 5 attempts. A browser can be remembered for 30 days to skip the code. Passkeys
(WebAuthn) can replace the password-and-code step entirely, and the portal offers to
set one up after sign-in. Five wrong passwords lock the account for 15 minutes. The
portal keeps its tokens in `sessionStorage`, so each browser tab has its own session;
the commit that made the change describes it as isolating tabs "to prevent portal
leakage". Access tokens last 8 hours.

**Over.** The second factor is an emailed code, not an authenticator app or SMS. No
reason is recorded.

**Trade-off.** Nothing extra to install for teachers, but the second factor is only as
strong as the staff email account.

*Code:* `backend/routes/authRoutes.js`, `backend/routes/passkeyRoutes.js`,
`portal/src/pages/auth/LoginPage.jsx`, `portal/src/store/authStore.js`.

### 11. Students have no password: the phone is the credential

**Problem.** Students should not manage passwords, but a stolen session must not last.

**Choice.** A teacher or admin prints a QR code (or a 6-character code) per student;
scanning it enrolls the phone and starts a session. Student access tokens last one
hour. Every refresh replaces the refresh token, and the old one is retired in the same
atomic update that names its replacement, so a retired token presented again within
60 seconds gets that same replacement rather than an error. After 60 seconds, a reused
token ends every session the student has, the thief's included. Both apps refresh and
retry once on an expired token, including the iOS notification extension. Refresh
requests have their own rate limits: a tight one per token and a loose one per IP
address (1,000 requests per 15 minutes).

**Over.** The record explains each piece. The 60-second grace exists because an honest
client can present the same token twice (a response lost in a network handoff and
retried; the iOS app and its notification extension sharing one token), and both apps
treat a refused refresh as a dead session that costs the student a re-enrollment.
Refresh got its own limits because a school puts hundreds of phones behind one
address, and the shared sign-in limit (30 requests per 15 minutes per address) would have
refused most of them. Until December 2026 student tokens lasted 30 days with rotation off;
that switch was removed rather than defaulted on, because leaving it "would let a stray
env var quietly switch the protection back off".

**Trade-off.** More refresh traffic and more client complexity (refresh-and-retry in
both apps). The setup code itself is the weak point: 6 hex characters, limited only per
IP address (an open gap, see [Security](#security)).

*Code:* `backend/utils/tokenService.js`, `backend/middleware/refreshRateLimit.js`,
`ios/.../Core/Services/Network/AuthorizedRequestRetry.swift`,
`android/.../data/api/TokenAuthenticator.kt`.

### 12. Collect as little about minors as possible

**Problem.** The users are children, and student-privacy law (COPPA and FERPA in the
US) applies to schools and their vendors.

**Choice.**
- **Location stays on the phone.** The campus boundary comes down to the phone as a
  polygon and the on-campus check runs locally; in the iOS code's words, "Location data
  NEVER leaves the device... The backend receives only an on/off campus boolean." The
  Android app sends the same flag and no coordinates.
- **App choices stay on the phone.** The server sees policy keys, never the tokens or
  the student's selections.
- **Names are encrypted at rest.** Student and staff names are stored as AES-256-GCM
  ciphertext; queries that would need plaintext names fail loudly instead of returning
  wrong results.
- **Logging helpers mask personal data** outside a developer machine (masking is applied
  call by call, and at least one route still logs a raw email address), and the iOS
  privacy manifest declares no tracking.
- **Audit logs** are kept for 7 years; a code comment ties this to FERPA.

**Over.** For names, an off-the-shelf encryption plugin was measured first and failed 6 of
the 8 access patterns it was tested against, silently; it was replaced by a purpose-built layer (see
[docs/DECISIONS.md](docs/DECISIONS.md#names-encrypted-in-place-not-by-an-off-the-shelf-plugin)).

**Trade-off.** The server cannot search or sort by name in the database, so those few
screens do it in memory. Email addresses stay readable because sign-in looks them up.
No compliance audit or certification was ever done; these are design choices, not
attestations.

*Code:* `ios/.../Core/Services/Compliance/GeofenceManager.swift`,
`backend/utils/fieldEncryption.js`, `backend/utils/logger.js`, `backend/models/AuditLog.js`.

## Security

Before this copy was published, two reviews looked for ways to misuse the backend, in
July and December 2026, and the holes they found were closed. The December review found
the most serious ones. Each fix came with a test, and most of those tests were also run
against the old code, where they fail:

- **Session takeover without a password.** Sending a MongoDB operator
  (`{"$ne": null}`) instead of a refresh token matched the first token on file and
  returned that user's session. Now any `$`-prefixed key in a request is refused
  app-wide, and token lookups insist on plain strings.
- **Cross-school access.** A newly invited admin whose token named no school was treated
  as unrestricted; a teacher could attach their policy to any class; admins could edit
  staff shared with a neighboring school, message another school's students, and link
  another school's courses, terms and periods to their own classes. Each check now
  requires the target to belong to the caller's school.
- **Accounts that would not lock.** Suspension changed a field that sign-in, token
  refresh and the access check never read, so suspended users kept signing in. Logout and password resets left access tokens working, and
  resetting a student's phone setup left the old phone signed in. All of these now end
  every session at once.
- **Long-lived tokens.** Student access tokens lasted 30 days and refresh tokens never
  rotated (decision 11 describes the replacement).
- **Smaller fixes:** names encrypted at rest; teacher exceptions capped at the school's
  maximum (60 minutes by default); the JWT algorithm pinned; HTML escaped in emails;
  errors no longer reveal stack traces; developer routes off unless `NODE_ENV` is
  explicitly `development` or `test`; no default passwords in developer tools; names and
  notification titles kept out of logs.

The July review added security headers (`helmet`), verified the roster webhook's
signature (it now fails closed) and closed an OAuth callback that had no CSRF
protection.

**Still open**, among others: the 6-character setup codes can be guessed with enough
networks; App Attest results are logged but never enforced; a phone's hardware ID is
its only credential for reconnecting; iOS tokens live in the shared app container
rather than the Keychain; sessions in regular use never expire; and a role change takes
effect only when the access token expires (up to 8 hours). The full list, with the
controls as built, is in [docs/SECURITY.md](docs/SECURITY.md).

No penetration test or outside audit was ever done.

## What was finished and what wasn't

**Built and working in testing:**
- The backend, with 905 automated tests across 73 test files (in-memory MongoDB, every
  outside service mocked).
- The portal for administrators, teachers and internal super admins: schedules,
  calendars, policies, rosters, accommodations, exceptions, announcements, a compliance
  dashboard, a geofence editor and QR code printing.
- The iOS app, tested on physical phones through TestFlight (the build number reached
  161). The Android app, developed and run in debug builds only.
- The roster sync, against EdLink's sandbox district.

**Not finished:**
- **Never released** on the App Store or Google Play. The Android app has no release
  signing configuration, and the iOS app still needs its privacy "nutrition label"
  data, a production push entitlement and submission tooling
  ([docs/ios/PRIVACY_MANIFEST.md](docs/ios/PRIVACY_MANIFEST.md)).
- **Thin tests on the phones.** iOS has 5 unit tests (refresh-token storage, besides
  Xcode's empty template test) plus two command-line harnesses with 38 checks that
  compile shipping networking code for macOS; Android has 8 unit tests, all about token
  refresh, 2 of which need a running backend. Nothing tests enforcement, scheduling or
  geofencing on either phone. Only the backend tests run in CI.
- **Live Activities** on the lock screen are fully built but switched off in code, after
  their extension crashed in a loop under an iOS watchdog timeout.
- **Known defects:** on iOS, the 15-minute checkpoint overwrites the "was Screen Time on"
  flag before reading it, so its revocation alert never fires (the period-boundary check
  still catches revocation); iOS does not report clock tampering (it uses server time for
  its own decisions, but nothing reads the tamper flag); and, from a reading of the code,
  the iCloud copy of the refresh token that lets a new phone resume a session goes stale
  once tokens rotate ([docs/DECISIONS.md](docs/DECISIONS.md#ios-session-tokens-are-deleted-with-the-app));
  on Android, Settings and the app stores are meant to stay blocked through lunch and
  passing time but are blocked only during enforced class periods.
- **No deployment configuration** in the repository: hosting was set up by hand.
- **The portal has no tests.** Its production build is one 2.6 MB JavaScript bundle with
  no code splitting.
- **Background jobs run on timers inside the API process** with no distributed lock, so
  the backend would need changes to run more than one instance.

## Running the tests and builds

Requirements: Node.js 20 or newer. Xcode for the iOS app (running it needs a physical
iPhone and Apple's Family Controls entitlement; Screen Time APIs do not work in the
Simulator). Android Studio for the Android app.

**Backend tests** (no database or credentials needed; an in-memory MongoDB replica set
starts automatically):

```bash
cd backend
npm ci
npm test            # 73 test files, 905 tests
```

**Running the backend** needs MongoDB and a configuration file. Copy
`backend/.env.example` to `~/.config/pawse/backend.env` (or point `PAWSE_ENV_FILE` at your
copy) and fill it in; at minimum `MONGO_URI`, `JWT_SECRET` and `ENCRYPTION_KEY` (32
random bytes, base64). Then `npm run dev`.

**Portal and website:**

```bash
cd portal  && npm ci && npm run build     # or npm run dev; settings in portal/.env.example
cd website && npm ci && npm run build     # settings in website/.env.example
```

**iOS** (unsigned build for a generic device; no simulator involved):

```bash
xcodebuild -project ios/PawseStudent/PawseStudent.xcodeproj -scheme PawseStudent \
  -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build

# The two harnesses compile shipping iOS networking code for macOS and test it
sh ios/tools/api-auth-retry-tests/run.sh
sh ios/tools/extension-auth-tests/run.sh
```

**Android** needs a Firebase config: copy `android/app/google-services.json.example` to
`android/app/google-services.json` (or use your own Firebase project's file), and set
`sdk.dir` (and optionally `MAPS_API_KEY`) in `android/local.properties`.
`android/gradle.properties` points Gradle at Android Studio's bundled JDK on macOS; change
`org.gradle.java.home` on other systems.

```bash
cd android
./gradlew :app:assembleDebug :app:testDebugUnitTest
```

## Designs

The interface designs for the apps, portal and website are in Figma:
<https://www.figma.com/design/fUVdOFpMi1oaqepfD0VrmV>

## Names in the code

Pawse was called Lock In until a rebrand in February 2026. The iOS bundle identifiers
(`com.LockInApp.*`) and App Group (`group.com.LockInApp.DeviceActivityMonitor`) were
deliberately left on the old name: Apple grants the Family Controls entitlement to
specific bundle identifiers, and renaming them would have meant requesting it again.
The Android application ID (`com.lockinapp.student`) also still carries the old name,
while its Kotlin packages use `com.pawseapp.student`.

## License

None. This code is shared for reading only. All rights reserved: no license is granted to
use, copy, modify or distribute it.
