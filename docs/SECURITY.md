# Security

This describes the backend's security controls as implemented in this repository,
checked against the code in December 2026, and lists the gaps that remain open. File
paths are relative to `backend/` unless they say otherwise.

## Summary

| Layer | What the code does | Where |
|-------|---------|------------------|
| **Access tokens** | Bearer JWTs verified with the algorithm pinned to **HS256**; any special-purpose token (the MFA step token, the onboarding token) is refused as an access token. Staff tokens last **8 hours**, student tokens **1 hour** (`STUDENT_ACCESS_TOKEN_TTL` overrides). Every token carries a `tv` (token version) claim that is checked, together with account status, against the database on each request, so a session can be ended before its token expires. | `utils/tokenService.js`, `utils/loginHelper.js`, `middleware/authMiddleware.js` |
| **Refresh tokens** | Opaque random IDs in a collection with a TTL index (30 days staff, 90 days students, counted from last use). **Rotated on every use**, with a 60-second reuse grace; a later reuse of a retired token ends every session the account holds. | `utils/tokenService.js`, `models/RefreshToken.js` |
| **Roles and tenancy** | `isTeacher` / `isAdmin` / `isTeacherOrAdmin` / `isSuperAdmin` read the role from the token; the staff checks also require a school on the token. Routes compare the token's school to the target record's school; admin writes reach only users whose home school is the admin's. | `middleware/roleMiddleware.js`, `middleware/authMiddleware.js` |
| **Passwords** | bcrypt, cost 10; account-status checks padded with a throwaway hash against timing attacks; 5 failures lock the account for 15 minutes, logged with the IP. | `routes/authRoutes.js` |
| **MFA** | A random 6-digit code sent by **email** (not an authenticator app, not SMS), stored bcrypt-hashed, valid 10 minutes, 5 attempts. A 30-day trusted-device cookie skips the code on a remembered browser. | `routes/authRoutes.js`, `models/TrustedDevice.js` |
| **Passkeys** | WebAuthn registration, sign-in and removal (`@simplewebauthn` v13), subject to the same lockout and its own rate limit. | `routes/passkeyRoutes.js`; `portal/src/pages/auth/LoginPage.jsx` |
| **Device attestation** | iOS App Attest on the foreground compliance heartbeat: CBOR assertion verification, RP ID hash, replay counter. A missing or failed assertion is **logged, and the request still proceeds**; Android and not-yet-attested phones skip the check. | `middleware/attestMiddleware.js`, `routes/attestRoutes.js` |
| **Encryption at rest** | Student and staff names, and teacher-alert titles that embed a name, are encrypted with **AES-256-GCM** under `ENCRYPTION_KEY`; the server refuses to start without a valid key. EdLink OAuth tokens are encrypted with AES-256-GCM under `EDLINK_TOKEN_ENCRYPTION_KEY`. Email addresses are not encrypted. | `utils/fieldEncryption.js`, `models/User.js`, `models/EdLinkIntegration.js` |
| **Rate limiting** | Per route, not global: sign-in 30 per 15 minutes per IP, email-sending routes 5, contact form 5, passkey sign-in 20, sensitive profile operations 10 per user. Token refresh has its own limiter keyed on the token (see below). | `routes/authRoutes.js`, `routes/passkeyRoutes.js`, `routes/contactRoutes.js`, `routes/userRoutes.js`, `middleware/refreshRateLimit.js` |
| **Headers and CORS** | `helmet` app-wide: CSP `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, HSTS 180 days with subdomains, `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, `X-Powered-By` removed. CORP is set to `cross-origin` so the portal can read API responses. CORS allows only the https production sites (localhost only on a developer machine); requests with no Origin header are allowed, for the phone apps. | `app.js` |
| **Input handling** | Any `$`-prefixed key in a body, query string or cookie is refused (NoSQL operator injection); lookup identifiers on unauthenticated endpoints must be plain strings; admin update routes take explicit field allowlists. No schema-validation library. | `middleware/rejectQueryOperators.js`, `routes/authRoutes.js` |
| **Audit logging** | Auth events and admin actions recorded with IP; retention **7 years** (TTL index). | `models/AuditLog.js` |

## Authentication

- **Access tokens** are JWTs signed with `JWT_SECRET`. Any token carrying a `purpose`
  claim (the 10-minute MFA step token, the onboarding token) is refused by the
  access-token middleware.
- **Refresh tokens** rotate on every presentation (`utils/tokenService.js`,
  `rotateRefreshToken`): the presented token is retired in one atomic database update
  that also names its replacement, and the replacement is returned. There is no switch
  to turn rotation off. A retired token presented again within 60 seconds gets that same
  replacement, because two parts of one client can race on a token (a response lost to a
  network handoff and retried; the iOS app and its notification extension sharing one
  token). Presented after the window, it revokes every session the account holds,
  access tokens included, because the server cannot tell the owner from a thief (the
  pattern described in RFC 9700). A used token's record is kept until the token's own
  expiry, so a late replay is caught for as long as the token could have been accepted.
  Both phone apps store the refresh token the server returns: iOS in
  `APIService.performTokenRefresh` and in the notification extension's
  `ExtensionHeartbeatClient`, Android in `TokenAuthenticator`.
- **An expired access token is recovered from, not fatal.** Every authenticated iOS call
  goes through `AuthorizedRequestRetry` (refresh once on a 401, resend once), including
  the compliance heartbeat; the notification extension does the same in-process. Android
  sends every authenticated call through one OkHttp client whose `TokenAuthenticator`
  does the same. The extension never clears stored tokens on a refusal: only the main
  app, which can show the QR re-enrollment flow, ends a session. Covered by
  `__tests__/security/shortLivedStudentToken.test.js` (with a 1-second token lifetime),
  `ios/tools/api-auth-retry-tests/run.sh` and `ios/tools/extension-auth-tests/run.sh`.
- **Revocation.** `revokeAllTokensForUser` (and `revokeSessionsForUsers` for a batch) in
  `utils/tokenService.js` bumps `User.token_version` and deletes the user's refresh
  tokens. It runs when an admin suspends or deactivates an account, on logout, when a
  password is set through an invite or reset link, and on every path that resets a
  student's onboarding, so a replaced phone is signed out. The middleware checks the
  token's `tv` claim and `account_status` on every request (one indexed lookup), so a
  suspended account is refused at once. Tokens minted before the claim existed carry no
  `tv` and skip the check until they expire.
- **Lockout:** 5 failed attempts lock the account for 15 minutes and are logged with the
  IP.

## Authorization

- Role checks read the role from the token (`middleware/roleMiddleware.js`). The staff
  checks also require a school on the token, so a newly invited admin whose school has
  not synced yet is refused rather than treated as unrestricted. Account status and
  token version are re-read on each request; the role is not, so a demotion takes effect
  when the token expires (up to 8 hours).
- Admin writes to users (edit, delete, reset, regenerate setup code) reach only users
  whose **home** school is the admin's. People who work at several schools appear in
  each roster but can be changed only by their home school.
- Update routes for policies, schools and calendars accept an explicit list of editable
  fields. A teacher's policy can be attached only to classes the teacher actively
  teaches, and every record a class or period links to (course, term, period) must
  belong to the same school.
- **Multi-tenancy** is enforced in the route handlers: each school-scoped route compares
  the school on the token with the school of the record it reads or writes. Every
  scoped query has to carry that check.

## Data protection

- **In transit:** HTTPS, terminated by the hosting provider (not configured in this
  repository).
- **Names at rest:** a Mongoose plugin in `utils/fieldEncryption.js` encrypts
  `User.first_name`, `middle_name`, `last_name` and `TeacherNotification.title` with
  AES-256-GCM under `ENCRYPTION_KEY` (32 random bytes, base64). Stored values look like
  `enc:v1:<base64 iv|tag|ciphertext>`, with `<Model>.<field>` bound in as authenticated
  data so a ciphertext cannot be moved to another field. A fresh IV per write means equal
  names do not produce equal ciphertexts.

  An off-the-shelf plugin (mongoose-encryption) was tried first and measured against
  this codebase's real access patterns: it broke 6 of 8, all silently, because it moves
  encrypted fields into a single blob. This design keeps each field in place, so it
  survives them; `__tests__/security/nameEncryption.test.js` covers each:

  | Pattern | How it is handled |
  |---|---|
  | hydrated documents, `toJSON()` / `toObject()` | path getters decrypt; the schema sets `getters: true` |
  | `.lean()`, including lean `populate()` from other models | a post-query hook decrypts the plain objects |
  | `.select('first_name last_name')` | the fields still exist at rest, so projection works |
  | `save()`, `create()`, update queries, `bulkWrite()` (roster sync) | path setters encrypt |
  | `.sort({ last_name: 1 })` | **refused with an error**; the routes that list people by name sort in memory |
  | `find({ first_name })`, regex search | **refused with an error**; admin student search matches in memory |
  | `.aggregate()` | returns ciphertext; no aggregation in the codebase reads a name |

  Rows written before encryption still read correctly (no prefix means plaintext).
  `node scripts/encryptUserNames.js` counts them and `--apply` converts them in place; it
  is idempotent and prints counts only.

  **Not encrypted:** email addresses, because sign-in and password reset look them up by
  equality (encrypting them would need a keyed blind index alongside). Audit rows refer
  to people by ID and record which name fields changed, not the names. An announcement
  stores its sender's display name (staff only) readably.
- **On the phone (iOS):** only an on/off-campus flag and compliance status leave the
  device; the campus boundary check and app selections stay local. Access and refresh
  tokens live in App Group `UserDefaults` rather than the Keychain, so the notification
  extension can read them (`ios/PawseStudent/PawseStudent/Core/Services/Security/KeychainTokenStorageService.swift`).

## API security

- **Refresh endpoints are limited separately** (`middleware/refreshRateLimit.js`): 10
  requests per 15 minutes per refresh token (keyed on a SHA-256 of the token, so the
  credential never becomes a map key), plus a ceiling of 1,000 per IP. A shared per-IP
  limit would be unsafe here: a school puts hundreds of phones behind one address, and
  both phone apps treat a refused refresh as a dead session that needs QR re-enrollment.
  The IP fallback collapses IPv6 addresses to a subnet prefix.
- **CORS** (`app.js`): an allowlist of the https production sites, extendable with
  `CORS_ALLOWED_ORIGINS`; localhost ports are added only when `NODE_ENV` is `development`
  or `test`. Plain-http copies of the production sites are refused, because with
  credentials on, an attacker on the same network could otherwise serve one and read the
  API's answers. A refused origin gets a JSON 403.
- **Errors** (`middleware/errorHandlers.js`, registered last): unknown routes get a JSON
  404, and every error answers `{ success: false, message }` with the standard phrase for
  its status, never the error's own message or a stack trace.
- **Environment:** only an explicit `NODE_ENV` of `development` or `test` counts as a
  developer machine (`utils/runtimeEnvironment.js`). Anything else, including an unset
  value, is production: developer routes are not mounted, cookies are `secure` and logs
  mask personal data.
- **Webhooks:** `POST /api/edlink/webhooks` verifies an HMAC-SHA256 signature over the
  raw request body against `EDLINK_WEBHOOK_SECRET`, compared in constant time, and fails
  closed: with no secret configured it answers 503. The handler only logs events.
- **Legacy EdLink OAuth is closed.** `POST /api/edlink/connect` and
  `GET /api/edlink/callback` both answer 410 Gone. The callback accepted a `state` value
  without validating it, and its initiator was already disabled, so the only callers left
  were unsolicited ones. Reviving that flow needs a server-side, single-use `state` store.
- **NoSQL operator injection** is refused app-wide (`middleware/rejectQueryOperators.js`),
  mounted after the body and cookie parsers and before every router: any `$`-prefixed key
  in the body, query string or cookies gets a 400. Mongoose's `sanitizeFilter` was not
  used because it also neutralizes operators the code writes into its own filters. The
  unauthenticated auth and phone endpoints also take identifiers only as plain strings,
  because a JSON list passes the operator guard and Mongoose reads a list as "any of
  these".
- **Emails** HTML-escape every typed value (contact form, feedback, names), so a public
  form cannot plant markup in mail sent from the product's own address.

## Secrets handling

- Nothing secret lives in the repository. `config/secrets.js` is the single place the
  backend loads configuration from: `$PAWSE_ENV_FILE`, then `~/.config/pawse/backend.env`,
  then a legacy `backend/.env` (which loads but warns). Every script and entry point
  calls it. In production the host injects environment variables and no file is read.
- **Tests never load an env file.** Under `NODE_ENV=test` the loader refuses, so no test
  run can pick up a real database URI or cloud credential
  (`__tests__/security/secretsLoader.test.js`).
- `backend/.env.example` lists every setting with placeholder values.

## Known gaps

1. **Setup codes can be guessed.** A student enrolls a phone with a 6-character hex code
   (about 16.7 million values) that does not expire; the student ID is not required, and
   the only brake is the per-IP limit of 30 attempts per 15 minutes. A correct guess shows
   the student's name and grade and enrolls the guesser's phone as them. The fixes
   (longer codes, a required student ID, expiry, a per-school failure limit) each change
   onboarding, so this was left as a product decision.
2. **iOS tokens sit in the shared App Group container, not the Keychain**, so the
   notification extension can read them; a shared Keychain access group needs a
   provisioning change. The iOS recovery token syncs through iCloud Keychain, so anyone
   signed into the student's Apple ID on another device holds it.
3. **A phone's hardware ID is the only credential for reconnecting it.** It is long and
   random but appears in logs; a per-device secret issued at enrollment would close this.
4. **Role changes lag** until the token expires (up to 8 hours for staff). Suspension,
   logout and password changes take effect at once.
5. **Refresh and trusted-device tokens are stored as-is** (reset and invite tokens are
   hashed), so a database copy would hold live sessions.
6. **Teacher scope inside a school is broad**, possibly by design: any teacher can read
   the school's compliance list and dismiss its alerts, cancel a colleague's exception,
   or read any same-school student's compliance notes, and two teacher routes ignore the
   "no custom policies" setting. The daily exception limit is not enforced.
7. **Logs:** regenerated setup codes are logged at INFO, phone IDs at WARN, and accepting
   the legal terms logs a staff email. Audit rows take the client IP from the left end of
   `X-Forwarded-For`, which the client controls.
8. **Account enumeration and lockout:** some sign-in responses differ for real and
   unknown emails, and five wrong passwords lock an account (passkeys included) for 15
   minutes, which anyone who knows the email can repeat.
9. **Sessions slide with no outer limit.** A refresh token's lifetime restarts on every
   use, so a session used at least every 30 days (staff) or 90 days (students) never asks
   for the password again. Replay detection also ends at a stolen token's own expiry.
10. **App Attest does not reject.** Failed or missing assertions are logged, not refused,
    and the notification-extension heartbeat is not attested at all (an attestation
    round trip would not fit in the roughly 30 seconds iOS gives the extension).
11. **The EdLink token key falls back** to the JWT secret, or to plaintext, if
    `EDLINK_TOKEN_ENCRYPTION_KEY` is missing.
12. **Portal** keeps tokens in `sessionStorage` (readable by any injected script; none
    was found), and its hosting config sets no security headers.
13. **Debug logging:** the Android debug build logs full request bodies, including the
    auth header (release builds do not).
14. **No schema-validation library** (Joi, Zod or similar); validation is manual per
    route plus Mongoose schemas.
