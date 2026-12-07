# More design decisions

The [README](../README.md#design-decisions) covers the twelve decisions that shape Pawse
most. This file holds the rest, in the same form: the problem, the choice, what it was
chosen over, and the trade-off. The same rule applies: the code is the source of truth
for what was built, reasons come from what was written down at the time (commit
messages, code comments, design notes), and where no reason was recorded the entry
says so.

- [The compliance audit and its test instrument](#the-compliance-audit-and-its-test-instrument)
- [Names encrypted in place, not by an off-the-shelf plugin](#names-encrypted-in-place-not-by-an-off-the-shelf-plugin)
- [A silent phone is "unverified", not a violation](#a-silent-phone-is-unverified-not-a-violation)
- [Campus detection on the phone, tuned for battery](#campus-detection-on-the-phone-tuned-for-battery)
- [iOS session tokens are deleted with the app](#ios-session-tokens-are-deleted-with-the-app)
- [The server's clock over the phone's](#the-servers-clock-over-the-phones)
- [Every push is routed by platform](#every-push-is-routed-by-platform)
- [Backend tests that need nothing installed](#backend-tests-that-need-nothing-installed)
- [Secrets live outside the source tree](#secrets-live-outside-the-source-tree)
- [Only an explicit development setting counts as local](#only-an-explicit-development-setting-counts-as-local)
- [Browsers may call the API only from the https sites](#browsers-may-call-the-api-only-from-the-https-sites)
- [Background jobs run inside the API process](#background-jobs-run-inside-the-api-process)
- [Administrators decide how much teachers can unlock](#administrators-decide-how-much-teachers-can-unlock)
- [Live Activities built, then switched off](#live-activities-built-then-switched-off)
- [A teacher iPhone app, retired for the portal](#a-teacher-iphone-app-retired-for-the-portal)

## The compliance audit and its test instrument

**Problem.** By July 2026 the compliance system (README decision 4) had been running for
months, but it had never been tested end to end, and it was described at the time as
something that "never got fully finished and tested". A ruling was made that nothing in
it would be fixed until the whole subsystem had been audited.

**Choice.** The audit was written as tests. Its DEFECT tests (11 of them) asserted the
broken behavior, and so passed against the code as it stood; skipped CONTRACT tests
asserted the behavior the April 2026 redesign intended. Repairs then landed in a few
batches: each fix deleted the DEFECT tests it made fail and un-skipped or added the
matching CONTRACT tests, which now passed. The audit machine-verified twelve defects
and cited three more in the phone code. Among them: every report from the iOS
notification-service extension had failed with a server error since the day it
shipped, so the tier meant to survive a force-quit had never worked; the
sweep that escalates silent students re-stamped the very field it then checked, so no
student could escalate during a class period; and compliance pings sent Android push
tokens to Apple, whose rejection caused the server to delete them (see
[Every push is routed by platform](#every-push-is-routed-by-platform)).

**Over.** The audit's recommendation was a scoped seven-fix repair rather than fixing
only the first visible error (the one-word cause of the server errors), and it asked
for that repair to land before two planned security changes to student tokens.

**Trade-off.** Slower than patching as defects turned up, and the DEFECT tests had to be
maintained until each fix. In return each repair was proved twice: a test that had
pinned the bug failed, and a test of the intended behavior passed. The instrument
remains in the suite as 29 tests, none skipped. The written audit report itself is not
part of this copy.

*Code:* `backend/__tests__/audit/complianceSystemAudit.test.js`,
`backend/__tests__/audit/compliancePingPlatformAudit.test.js`,
`backend/jobs/complianceJobs.js`, `backend/routes/complianceRoutes.js`.

## Names encrypted in place, not by an off-the-shelf plugin

**Problem.** Every student's name sat in MongoDB in plain text, so anyone holding a copy
of the database (a leaked backup, an over-broad database user, a stolen laptop with a
dump on it) held the name of every child in every district.

**Choice.** A purpose-built Mongoose plugin encrypts each name field in place with
AES-256-GCM, under a key from the `ENCRYPTION_KEY` setting. A stored value looks like
`enc:v1:` followed by the IV, authentication tag and ciphertext. The model and field name
(`User.first_name`, for example) are bound in as authenticated data, so a ciphertext
copied into a different field fails to decrypt. Setters encrypt on every write path
(`save`, `create`, update queries, the roster sync's `bulkWrite`); getters and a
post-query hook decrypt on every read path (hydrated documents, `.lean()`, projections,
`populate`). Teacher alert titles, which embed a student's name, are encrypted too. A
query that filters, searches or sorts on an encrypted field is refused with an error.
A migration script converts existing rows, and values without the prefix are read as
legacy plain text in the meantime.

**Over.** The `mongoose-encryption` plugin, which had been in the code but switched off.
A measurement script in July 2026 ran it against this codebase's real ways of reading
users and found that only 2 of 8 survived. The plugin replaces the encrypted fields
with a single blob, so `.lean()` and field projections returned no name, sorting by last
name returned arbitrary order, equality lookups never matched and aggregation returned
null. Worst, a raw `$set` (the roster sync's path) was shadowed on read by the stale
ciphertext, so name updates would appear to succeed while every read returned the old
value. Every failure was silent: wrong data, not an error. The plugin, and the
measurement script that depended on it, were removed when the replacement landed.

**Trade-off.** The database can no longer search or sort by name, so the screens that do
so work in memory (`compareByName`). Losing the key makes every stored name unreadable,
and the server will not start without it. Email addresses are not encrypted, because
sign-in looks them up.

*Code:* `backend/utils/fieldEncryption.js`, `backend/models/User.js`,
`backend/scripts/encryptUserNames.js`, `backend/__tests__/security/nameEncryption.test.js`.

## A silent phone is "unverified", not a violation

**Problem.** A phone can stop answering for innocent reasons (no signal, Low Power Mode,
iOS delaying background work, a student who is simply absent) as well as because the
student turned Pawse off. Teachers need to hear about the second without being flooded
by the first.

**Choice.** Every 5 minutes during school hours a sweep looks at students in the current
class period whose phone has not reported for 10 minutes (two sweep intervals). If the
phone last reported being off campus, the student is logged as absent and nothing
escalates. Otherwise, including when the location is unknown, the miss count goes up and
the status becomes Unverified, which the portal shows as "Unresponsive". When the count
first reaches 4, the student's current teacher is notified so someone can check in
person. Non-Compliant is reserved for confirmed violations: a push token Apple reports
as unregistered, a detected violation, or permissions turned off. Outside school hours
the sweep resets Unverified and Non-Compliant students to Unknown and clears the count,
so every day starts fresh.

**Over.** The code comment gives the reason for the separate status: it "reduces false
positives from network issues, iOS throttling, Low Power Mode, etc." The sweep used to
judge silence by when the server last pinged the phone; the July 2026 audit found that
the sweep re-stamped that time itself every cycle, so no student in class could ever
escalate. It now judges by when the phone last reported, which only the phone can
change.

**Trade-off.** A phone turned off on campus is reported as Unresponsive, not as a
violation, and the teacher alert takes 25 to 30 minutes of silence (a first miss at 10
to 15 minutes, then three more 5-minute sweeps). Only students in a
restricted period are judged; nothing accrues at lunch or in free periods.

*Code:* `backend/jobs/complianceJobs.js` (`HEARTBEAT_STALE_MS`, `TEACHER_NOTIFY_THRESHOLD`),
`portal/src/components/teacher/StudentDeskGrid.jsx`.

## Campus detection on the phone, tuned for battery

**Problem.** Restrictions apply on campus, and escalation treats an off-campus student as
absent, so the phone has to know where it is. Continuous GPS drains a battery, and a
student's location is sensitive data.

**Choice.** The school draws its campus boundary in the portal and the phone downloads it
as a polygon. On iOS, region monitoring (zero-battery "tripwire" regions plus a bounding
circle) and significant-location-change events, which still fire after a force-quit,
wake the app near the boundary; it then takes a 15-second high-accuracy GPS fix, checks
the point against the polygon itself and stops. Monitoring runs only from 6 AM to 30
minutes after school ends. Arriving on campus triggers a full policy sync. The server
receives only an on-campus or off-campus flag.

**Over.** The code comments give battery and privacy as the reasons for each piece. No
alternative is recorded. A March 2026 change applied "additional data minimization in
geo payloads across ios/android".

**Trade-off.** The location check needs the "Always" location permission to work in the
background. On Android a faked GPS location is reported to the server but still honored
on the phone (see the README, decision 5); the iOS code does not check for one.

*Code:* `ios/PawseStudent/PawseStudent/Core/Services/Compliance/GeofenceManager.swift`,
`portal/src/components/admin/GeofenceMap.jsx` (the boundary editor).

## iOS session tokens are deleted with the app

**Problem.** Deleting and reinstalling an iOS app does not clear its Keychain entries.
A reinstalled Pawse could find a session in the Keychain that no longer matched the
app's other state.

**Choice.** The access and refresh tokens live in the App Group's shared `UserDefaults`,
which iOS deletes with the app; the code comment says this "eliminates the split-brain
state on reinstall". The shared container also lets the extensions read the token. On a
reinstall the app first tries to reconnect by its vendor identifier (IDFV), then an
iCloud Keychain copy of the refresh token saved at enrollment (so a new phone on the
same iCloud account can resume), and only then asks for a QR code.

**Over.** The Keychain, after which the class that stores the tokens is still named
(`KeychainTokenStorageService`), and where the iCloud recovery copy still lives.

**Trade-off.** App Group `UserDefaults` are not encrypted the way Keychain items are; this
is listed as an open gap in [SECURITY.md](SECURITY.md). A reading of the code also
suggests the iCloud copy no longer works: it is written only at enrollment and
reconnect, refresh tokens now rotate on every use, and a retired refresh token
presented more than 60 seconds after it was replaced ends every session the student
has. This has not been tested on a device.

*Code:* `ios/PawseStudent/PawseStudent/Core/Services/Security/KeychainTokenStorageService.swift`,
`ios/PawseStudent/PawseStudent/Features/ContentView.swift`, `backend/utils/tokenService.js`.

## The server's clock over the phone's

**Problem.** In the code's words, "Students may attempt to manipulate their device clock
to bypass restrictions."

**Choice.** The iOS app measures the offset between its clock and the server's
(`/api/time`, with a public time service as a fallback) and uses the corrected time in
its own decisions. An offset of more than 5 minutes sets a tampering flag.

**Over.** No alternative is recorded.

**Trade-off.** Until the first successful sync the offset is zero and the phone's own clock
is used. Nothing reads the tampering flag, so clock changes are corrected for but never
reported (listed in the README as a known defect).

*Code:* `ios/PawseStudent/PawseStudent/Core/Services/Network/TimeService.swift`,
`backend/routes/timeRoutes.js`.

## Every push is routed by platform

**Problem.** A push token is a bare string that does not say whether it belongs to Apple's
service or Google's. The compliance ping took a list of token strings and sent every
one to Apple. Android tokens drew Apple's "bad device token" error, which the server
read as a dead phone, so it deleted them. Android sends its token only at enrollment,
on a fresh-install reconnect, or when Firebase rotates it, so the loss was effectively
permanent: every enrolled Android student lost all push delivery (policy syncs,
exception grants, the morning deletion check) on roughly their first day inside a class
period.

**Choice.** The compliance ping now takes a student, not tokens, as the sync and heartbeat
pushes already did, and looks up that student's enrolled devices itself, splitting
tokens by platform. iOS gets the passive alert push;
Android gets a high-priority Firebase data message that the app answers with an
immediate report. Delivery failures are judged by each service's own error codes. One
Apple error that describes the server's own credentials, not the device, no longer
counts as a dead token, because treating it as one "destroyed good tokens wholesale".

**Over.** Adding an Android branch to the old function. The commit that made the change
puts it this way: "The signature was the defect, not a missing branch."

**Trade-off.** Each send does a database lookup for the student's devices. In return a
caller of these pushes cannot hand the wrong platform's token to a push service.

*Code:* `backend/services/pushNotificationService.js`,
`backend/__tests__/audit/compliancePingPlatformAudit.test.js`,
`android/app/src/main/java/com/pawseapp/student/service/PawseFcmService.kt`.

## Backend tests that need nothing installed

**Problem.** The backend talks to MongoDB, Apple, Google, Amazon and EdLink. Tests that
needed any of those would be slow, flaky, or dangerous.

**Choice.** The Express app lives in `app.js` and the process entry point in `server.js`,
so tests import the app "without starting the server or connecting to a database" (the
reason given in `server.js`); the background jobs are started from `server.js` too. Jest starts one in-memory
MongoDB replica set for the whole run; a replica set, not a single server, because
several routes use multi-document transactions, which MongoDB allows only on replica
sets. Every outside service (email, push, EdLink) is replaced with a mock before any
route loads.

**Over.** No alternative is recorded.

**Trade-off.** The suite never proves that an email or push is actually delivered. A
mock list can also drift: the audit found that the mocks never listed the compliance
ping function, so the job's tests had been calling an undefined function into the
job's own error handler.

*Code:* `backend/app.js`, `backend/server.js`, `backend/__tests__/helpers/globalSetup.js`,
`backend/__tests__/helpers/mocks.js`.

## Secrets live outside the source tree

**Problem.** A secrets file next to the source is "one `git add -f` or one careless
archive away from being published" (the code comment's words).

**Choice.** The backend reads its settings from `PAWSE_ENV_FILE` if set, otherwise
`~/.config/pawse/backend.env`, and only then from a legacy `backend/.env`, with a loud
warning. Under `NODE_ENV=test` no file is loaded at all (unless a run opts in with
`PAWSE_ALLOW_ENV_FILE_IN_TEST`), because the real file would put a live database
connection string and live cloud credentials into every test worker, "one stray
unmocked call away from touching production". A test also checks that two files that
once held credentials (a super-admin seed script and an EdLink developer tool) no
longer do.

**Over.** The conventional `backend/.env` file, which is still honored, with a warning.

**Trade-off.** One extra setup step outside the repository for anyone running the
backend.

*Code:* `backend/config/secrets.js`, `backend/__tests__/security/secretsLoader.test.js`,
`backend/__tests__/security/committedCredentials.test.js`.

## Only an explicit development setting counts as local

**Problem.** Developer conveniences (developer routes, relaxed cookies, unmasked logs,
local origins) must never be switched on in production by accident.

**Choice.** Only `NODE_ENV=development` or `NODE_ENV=test` counts as a developer's
machine. Anything else, including an unset or misspelled value, gets production
behavior.

**Over.** Every check used to read `NODE_ENV !== 'production'`, which, in the code
comment's words, "failed open": a deploy that forgot to set the variable got developer
behavior.

**Trade-off.** A developer who forgets to set `NODE_ENV` gets production behavior locally
(masked logs, no developer routes).

*Code:* `backend/utils/runtimeEnvironment.js`.

## Browsers may call the API only from the https sites

**Problem.** The API accepts credentials from browsers, so the list of websites allowed
to call it decides which pages can read its answers.

**Choice.** The allowed origins are the https production sites, any origins listed in
`CORS_ALLOWED_ORIGINS`, and the localhost development ports only on a developer's
machine. Requests with no `Origin` header (the phone apps) are not browser requests and
pass.

**Over.** Plain-http copies of the production sites, which were allowed before. The code
comment explains why they were removed: with credentials on, "an on-path attacker could
otherwise serve a page as http://portal.pawseapp.com and read the API's answers."

**Trade-off.** Any new website (a staging site, say) has to be added through
`CORS_ALLOWED_ORIGINS`.

*Code:* `backend/app.js` (CORS configuration).

## Background jobs run inside the API process

**Problem.** Pawse needs work on a timer: the compliance sweep every 5 minutes, checks for
expired exceptions and period ends, the morning deletion check, and roster syncs.

**Choice.** `server.js` starts the jobs, which run on `setInterval` timers inside the same
Node.js process that serves the API. Some state lives only in memory; for example, the record of which
schools have had their morning deletion check today resets on restart, which the code
calls "harmless" (a duplicate ping).

**Over.** No reason is recorded. A code note suggests a scheduling library
("consider upgrading to node-cron for production"), because `setInterval` drifts. A
scaling roadmap written in January 2026 lists the fixes for later phases (a job queue
with concurrency limits for overlapping compliance runs; distributed locks and
queue-based sync for roster syncs); none of that was built.

**Trade-off.** Nothing extra to deploy. But running two copies of the API would run every
job twice, since there is no lock between instances.

*Code:* `backend/jobs/complianceJobs.js`, `backend/jobs/edlinkSyncJobs.js`, `backend/server.js`.

## Administrators decide how much teachers can unlock

**Problem.** Teachers can lift a student's restrictions with an exception (for research,
a music activity, or an emergency text). Without limits, any teacher could unlock any
phone for as long as they liked.

**Choice.** Each school's administrators set what teachers may do: whether teachers can
write their own policies; whether they can grant full-access exceptions or only
exceptions for a chosen list of apps (Calculator, Camera, Messages, Safari), app
categories and music apps; and the longest exception allowed (60 minutes by default).
The server enforces the policy switch, the full-access switch and, since December 2026,
the maximum length. A class-wide exception requires the teacher to hold an active teaching
enrollment in that class; an individual exception checks only that the student is in the teacher's
school.

**Over.** Before the December 2026 fix, the exception routes accepted any end time, and an
individual exception applies in every class the student attends, so, in the words of
the commit that added the cap, "a teacher could unrestrict a student's phone, in other
teachers' classes too, for a year."

**Trade-off.** One more settings page for administrators. A per-day limit on exceptions
(10 by default) is stored and accepted by the settings API, but no route enforces it and
the portal has no control for it. That was left open on purpose: "whether it counts
requests or students is a product decision, written up rather than guessed."

*Code:* `backend/models/School.js` (the `teacher_*` fields),
`backend/routes/teacherExceptionRoutes.js`, `backend/routes/teacherRoutes.js`,
`portal/src/pages/admin/TeacherActivityPage.jsx`.

## Live Activities built, then switched off

**Problem.** A lock-screen Live Activity showing the current period and its countdown is a
natural fit for a phone that changes behavior on a schedule.

**Choice.** The Live Activity was built, along with its extension and server-side support,
and then switched off with a single constant in the app.

**Over.** The code comment gives the reason: the extension's iOS watchdog timeout "causes
a crash loop where chronod repeatedly spawns and kills the extension, burning CPU.
Disabled until the extension is optimized." (`chronod` is the iOS system process that
runs widgets and Live Activities.)

**Trade-off.** The extension still ships in the app bundle but never runs.

*Code:* `ios/PawseStudent/PawseStudent/Core/LiveActivity/LiveActivityManager.swift`
(`isDisabled`), `ios/PawseStudent/PawseLiveActivity/`.

## A teacher iPhone app, retired for the portal

**Problem.** Teachers need to see their students' status and grant exceptions during
class.

**Choice.** A separate teacher iPhone app was built between July and August 2025 (rosters,
exceptions, printing setup codes) and removed in January 2026. Teachers use the web
portal, which has its own teacher pages.

**Over.** No reason for the removal is recorded.

**Trade-off.** One app fewer to build and ship, at the cost of teachers working from a
browser rather than an app.

*Code:* `portal/src/pages/teacher/`, `portal/src/layouts/TeacherLayout.jsx`.
