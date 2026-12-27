# Facebook Publisher

## Technical Architecture & MVP Implementation Specification

**Project type:** Local-first hybrid publishing tool\
**Target OS:** Windows 10 / Windows 11\
**User interface:** Chrome Extension (Manifest V3)\
**Local runtime:** Node.js + TypeScript\
**Database:** SQLite\
**Integrations:** Google Sheets API + Meta Graph API\
**Initial scope:** One Facebook Page, one Google Spreadsheet, text and
single-image posts

------------------------------------------------------------------------

## 1. Project objective

Build a tool that reads scheduled social posts from a Google Sheet and
publishes them to one Facebook Page automatically.

The user should be able to:

1.  Install and open a Chrome Extension.
2.  Connect a Google account and authorize access to a Google
    Spreadsheet.
3.  Connect a Facebook account and select one Page they manage.
4.  See imported posts and their publishing status.
5.  Choose a publishing mode for each post:
    -   `local`: the local application waits until the scheduled time
        and publishes the post through Meta Graph API.
    -   `facebook`: the local application submits the post to Facebook
        in advance with a scheduled publication time; Facebook publishes
        it later.
6.  Close Chrome while the local backend continues working.
7.  See results and errors reflected in both the extension and Google
    Sheet.

This is a **local-first** application, not a fully offline application.
Internet access is required to communicate with Google and Meta. For
`local` publishing, the Windows computer must be awake, logged in, and
connected to the Internet at the scheduled time. For `facebook`
publishing, the computer only needs to be running when the schedule is
submitted and when reconciliation is required.

## 2. Important implementation principles

Cursor should follow these principles throughout implementation:

-   Use TypeScript across the extension and backend.
-   Use a monorepo with shared types and validation schemas.
-   Keep all Google and Meta API calls in the backend. The extension
    must never contain access tokens or call these APIs directly.
-   Keep the backend independent of Chrome. Closing Chrome must not stop
    scheduling or publishing.
-   Use SQLite as the durable local source of operational state.
-   Treat Google Sheets as the content planning interface and a
    synchronized external record, not as the job queue.
-   Never publish the same post through both modes.
-   Never automatically retry an ambiguous publishing request. A timeout
    may happen after Facebook has accepted the post.
-   Store timestamps in UTC in SQLite. Interpret spreadsheet timestamps
    using an explicitly configured timezone; default to
    `Asia/Ho_Chi_Minh`.
-   Use database transactions and atomic state transitions to prevent
    two scheduler ticks from publishing the same post.
-   Use a persistent worker loop and due-job queries. Do not rely on an
    in-memory timer as the only record of scheduled work.
-   Add structured logs, validation, tests, and clear user-facing
    errors.
-   Do not scrape Facebook or automate its web UI. Use the official Meta
    Graph API and comply with Meta permissions and platform
    requirements.

## 3. Recommended technology stack

  -----------------------------------------------------------------------
  Area                    Technology              Notes
  ----------------------- ----------------------- -----------------------
  Monorepo                pnpm workspaces         Shared packages and
                                                  dependency management

  Language                TypeScript              Strict mode enabled

  Extension framework     WXT                     Chrome Manifest V3

  Extension UI            React                   Popup and
                                                  options/dashboard pages

  Backend runtime         Node.js LTS             Local background
                                                  process

  HTTP server             Fastify                 Local REST API

  Validation              Zod                     Validate API payloads
                                                  and imported Sheet rows

  Database                SQLite                  Durable local state

  ORM / migrations        Drizzle ORM             Typed schema and
                                                  migrations

  Scheduler               Custom polling worker   Query due jobs from
                                                  SQLite

  Google integration      Google Sheets API +     Read and write
                          OAuth 2.0               spreadsheet

  Meta integration        Meta Graph API          Publish and schedule
                                                  Page posts

  Logging                 Pino                    Structured logs and
                                                  rotating log files

  Testing                 Vitest                  Unit and integration
                                                  tests

  Packaging               `pkg`/`nexe` only if    Choose after validating
                          compatible, otherwise   native SQLite
                          `electron-builder` or a dependencies
                          Node runtime installer  

  Windows startup         Windows Task Scheduler  Start backend at user
                                                  logon
  -----------------------------------------------------------------------

**Packaging decision:** Do not assume that a single-file Node executable
will work with native SQLite dependencies. First build and test the
backend in development. Then choose a packaging method that reliably
bundles Node and native modules on Windows. The MVP may initially run
through a documented `start-backend.bat` and Windows Task Scheduler.

## 4. High-level architecture

``` text
+------------------------------------------------------+
|                  Chrome Extension                   |
|  Dashboard | Google Sheet setup | Page setup | Posts |
+----------------------------+-------------------------+
                             |
                   Local REST API / localhost
                   authenticated + origin checked
                             |
+----------------------------v-------------------------+
|                  Node.js Backend                     |
|                                                      |
|  Fastify API                                         |
|     |                                                |
|     +-- GoogleSheetsService                          |
|     +-- MetaAuthService                              |
|     +-- FacebookPublisherService                     |
|     +-- MediaService                                 |
|     +-- SyncService                                  |
|     +-- SchedulerWorker                              |
|     +-- ReconciliationWorker                         |
|     +-- SettingsService                              |
|                                                      |
|  SQLite: sheets, pages, posts, attempts, sync_runs,  |
|          settings, oauth_tokens                      |
+----------------------------+-------------------------+
                             |
                HTTPS outbound requests
                   /                 \
                  v                   v
          Google Sheets API       Meta Graph API
```

### 4.1 Chrome Extension responsibilities

-   Display connection status for the local backend.
-   Allow the user to connect Google and Meta accounts through
    backend-initiated OAuth flows.
-   Accept a Google Spreadsheet URL and worksheet/tab name.
-   Trigger a manual synchronization.
-   Display posts, schedule, mode, and status.
-   Allow safe actions such as retrying a confirmed failed post or
    cancelling a pending job.
-   Display logs and actionable errors.
-   Never store Google or Meta access tokens.

### 4.2 Backend responsibilities

-   Own OAuth flows and token storage.
-   Validate and parse Google Sheets URLs.
-   Read spreadsheet rows and map them to normalized post records.
-   Store posts and publishing jobs in SQLite.
-   Run scheduler and reconciliation workers independently of Chrome.
-   Download and validate media before upload.
-   Publish or schedule posts through Meta Graph API.
-   Update the Google Sheet after state changes.
-   Expose a protected local REST API to the extension.

### 4.3 Local API security

The backend must:

-   Bind only to `127.0.0.1`, never `0.0.0.0`.
-   Use a random local pairing secret or equivalent authenticated
    session mechanism between extension and backend.
-   Validate the expected extension origin where applicable.
-   Use strict CORS allowlisting for the built extension origin.
-   Protect state-changing endpoints against CSRF.
-   Reject requests with unexpected content types and oversized bodies.
-   Rate-limit sensitive endpoints.
-   Avoid exposing tokens, OAuth codes, or secrets in logs.
-   Use a fixed configurable port, default `3789`, and provide a clear
    port-conflict error.
-   Avoid treating localhost as inherently trusted.

For development, allow a documented development extension origin. For
production, configure the exact Chrome extension ID after
publishing/packing.

## 5. Monorepo structure

Create the following structure:

``` text
facebook-publisher/
├── apps/
│   ├── extension/
│   │   ├── entrypoints/
│   │   │   ├── popup/
│   │   │   ├── options/
│   │   │   └── background.ts
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   │   └── backend-api.ts
│   │   ├── hooks/
│   │   ├── types/
│   │   ├── wxt.config.ts
│   │   └── package.json
│   └── backend/
│       ├── src/
│       │   ├── app.ts
│       │   ├── server.ts
│       │   ├── config/
│       │   ├── routes/
│       │   ├── controllers/
│       │   ├── services/
│       │   │   ├── google-sheets/
│       │   │   ├── meta/
│       │   │   ├── publishing/
│       │   │   ├── scheduler/
│       │   │   ├── media/
│       │   │   └── sync/
│       │   ├── workers/
│       │   ├── database/
│       │   │   ├── schema/
│       │   │   ├── migrations/
│       │   │   └── seed/
│       │   ├── security/
│       │   ├── utils/
│       │   └── types/
│       ├── tests/
│       └── package.json
├── packages/
│   └── shared/
│       ├── src/
│       │   ├── schemas/
│       │   ├── types/
│       │   └── constants/
│       └── package.json
├── docs/
│   ├── architecture.md
│   ├── google-setup.md
│   ├── meta-setup.md
│   └── troubleshooting.md
├── .env.example
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── README.md
```

Keep secrets and runtime database files outside the source-controlled
repository, in an application data directory such as
`%LOCALAPPDATA%\\FacebookPublisher\\`.

## 6. Google Sheets data contract

Use one worksheet tab named `Content Calendar` by default. The user may
configure another tab name.

Required columns:

  Column   Header                 Required Description
  -------- -------------------- ---------- --------------------------------------
  A        `post_key`                  Yes Stable unique ID for a post
  B        `title`                      No Internal title
  C        `content`                   Yes Text content to publish
  D        `image_url`                  No Publicly accessible image URL
  E        `scheduled_at`              Yes Date and time in configured timezone
  F        `publish_mode`              Yes `local` or `facebook`
  G        `status`                    Yes Managed status
  H        `facebook_post_id`           No Published Facebook post ID
  I        `published_at`               No Actual publication time
  J        `error_message`              No Latest error

Example:

  -----------------------------------------------------------------------------------------------------
  post_key   title      content    image_url                   scheduled_at   publish_mode   status
  ---------- ---------- ---------- --------------------------- -------------- -------------- ----------
  POST001    Holiday    Example    https://example.com/a.jpg   2026-12-26     local          pending
                        caption                                15:00                         

  POST002    Family     Another                                2026-12-26     facebook       pending
                        caption                                16:00                         
  -----------------------------------------------------------------------------------------------------

### 6.1 Data rules

-   `post_key` must be unique and stable. Never use the row number as
    the post identity.
-   `scheduled_at` must be parsed deterministically. Do not rely on
    ambiguous locale-specific date parsing.
-   The configured timezone defaults to `Asia/Ho_Chi_Minh`.
-   Store normalized timestamps in UTC in SQLite.
-   `publish_mode` accepts only `local` or `facebook`.
-   A blank `image_url` means text-only post.
-   MVP supports one image per post. Multiple images and video are out
    of scope.
-   Validate content and image URL before creating a publish job.
-   For Google Drive images, implement a separate authenticated Drive
    download flow only if required. Do not assume every shared Drive URL
    is a direct image URL.
-   Do not download arbitrary local-network URLs. Protect the media
    downloader against SSRF: allow HTTPS, block
    localhost/private/link-local IP ranges, validate redirects, enforce
    file-size and content-type limits.

### 6.2 Sheet ownership and synchronization rules

Google Sheets is the user's content planning interface. SQLite is the
durable operational state store.

On import, read content fields and scheduling fields from the Sheet. On
result updates, write only managed output fields:

-   `status`
-   `facebook_post_id`
-   `published_at`
-   `error_message`

Do not overwrite the user's content, title, image URL, or schedule as
part of a status update.

Use `post_key` to locate the row. Cache the current row mapping during
sync, but re-resolve the row by `post_key` before writing to avoid
updating the wrong row after users sort or insert rows. Prefer a
dedicated immutable ID column and reject duplicate IDs.

If a post is already submitted to Facebook or published, changes to its
content or scheduled time in the Sheet must not silently create a second
post. Flag the row as needing review or apply a documented update
policy.

## 7. Database design

Use Drizzle ORM with SQLite migrations. Enable foreign keys and WAL mode
where appropriate.

### 7.1 `sheets`

Stores spreadsheet connection and worksheet configuration.

  Field            Type                   Notes
  ---------------- ---------------------- ----------------------------
  id               INTEGER PK             Local ID
  spreadsheet_id   TEXT UNIQUE NOT NULL   Google spreadsheet ID
  sheet_name       TEXT NOT NULL          Worksheet/tab
  timezone         TEXT NOT NULL          Default `Asia/Ho_Chi_Minh`
  is_active        INTEGER NOT NULL       Boolean
  last_synced_at   TEXT NULL              UTC ISO timestamp
  created_at       TEXT NOT NULL          UTC ISO timestamp
  updated_at       TEXT NOT NULL          UTC ISO timestamp

### 7.2 `pages`

Stores the selected Facebook Page. MVP uses one active Page, but the
schema should not prevent future multi-Page support.

  Field              Type                   Notes
  ------------------ ---------------------- -----------------------------------
  id                 INTEGER PK             Local ID
  facebook_page_id   TEXT UNIQUE NOT NULL   Meta Page ID
  page_name          TEXT NOT NULL          Display name
  token_ref          TEXT NOT NULL          Reference to secure token storage
  token_expires_at   TEXT NULL              If available
  is_active          INTEGER NOT NULL       Boolean
  created_at         TEXT NOT NULL          UTC ISO timestamp
  updated_at         TEXT NOT NULL          UTC ISO timestamp

### 7.3 `posts`

Stores normalized content and publishing state.

  Field                   Type                  Notes
  ----------------------- --------------------- ----------------------------------
  id                      INTEGER PK            Local ID
  sheet_id                INTEGER FK NOT NULL   Parent sheet
  page_id                 INTEGER FK NULL       Selected Page
  post_key                TEXT NOT NULL         Stable external ID
  title                   TEXT NULL             Internal title
  content                 TEXT NOT NULL         Post text
  image_url               TEXT NULL             Source image URL
  scheduled_at            TEXT NOT NULL         UTC ISO timestamp
  publish_mode            TEXT NOT NULL         `local` or `facebook`
  status                  TEXT NOT NULL         State machine below
  facebook_post_id        TEXT NULL             Published post ID
  facebook_scheduled_id   TEXT NULL             Scheduled object ID, if returned
  published_at            TEXT NULL             Actual publication time
  last_error              TEXT NULL             Latest error
  content_hash            TEXT NOT NULL         Detect content/schedule changes
  lock_token              TEXT NULL             Worker claim token
  locked_at               TEXT NULL             Claim time
  created_at              TEXT NOT NULL         UTC ISO timestamp
  updated_at              TEXT NOT NULL         UTC ISO timestamp

Constraints: - `UNIQUE(sheet_id, post_key)` - Check `publish_mode` is
`local` or `facebook`. - Index `(status, scheduled_at)`. - Index
`(sheet_id, post_key)`.

### 7.4 `publish_attempts`

Stores every external publish/schedule request.

  Field                Type                  Notes
  -------------------- --------------------- -------------------------------------------
  id                   INTEGER PK            Local ID
  post_id              INTEGER FK NOT NULL   Parent post
  attempt_number       INTEGER NOT NULL      Sequential per post
  publish_mode         TEXT NOT NULL         Mode used
  status               TEXT NOT NULL         `started`, `success`, `failed`, `unknown`
  request_at           TEXT NOT NULL         UTC timestamp
  response_at          TEXT NULL             UTC timestamp
  facebook_object_id   TEXT NULL             API result
  http_status          INTEGER NULL          HTTP status
  error_code           TEXT NULL             Meta/API error code
  error_message        TEXT NULL             Sanitized error
  request_metadata     TEXT NULL             Sanitized JSON; never include tokens

Constraint: `UNIQUE(post_id, attempt_number)`.

### 7.5 `sync_runs`

Tracks spreadsheet synchronization.

Fields: `id`, `sheet_id`, `status`, `total_rows`, `processed_rows`,
`started_at`, `finished_at`, `error_message`.

### 7.6 `app_settings`

Key-value application configuration. Fields: `key`, `value`,
`updated_at`.

Do not store access tokens or OAuth client secrets in this table.

### 7.7 `oauth_tokens`

Optional metadata table for OAuth token references, not raw secrets.

Fields: `id`, `provider`, `account_id`, `token_ref`, `expires_at`,
`scopes`, `created_at`, `updated_at`.

Actual token material must be stored in Windows Credential Manager or
another OS-protected secret store. The database stores only references
and metadata.

### 7.8 State machine

Use these states:

  -----------------------------------------------------------------------
  State                               Meaning
  ----------------------------------- -----------------------------------
  `pending`                           Imported and waiting

  `submitting`                        A worker has claimed the post and
                                      is sending a request

  `scheduled_on_facebook`             Meta accepted a future scheduled
                                      post

  `published`                         Confirmed published

  `failed`                            Definitive failure; safe to
                                      review/retry

  `unknown`                           Request outcome ambiguous; do not
                                      auto-retry

  `cancelled`                         Cancelled before submission or
                                      successfully cancelled remotely

  `needs_review`                      Source data changed or manual
                                      reconciliation required
  -----------------------------------------------------------------------

For `facebook` mode, `scheduled_on_facebook` is not the same as
`published`.

For `local` mode, the normal transition is:

`pending -> submitting -> published`

For `facebook` mode:

`pending -> submitting -> scheduled_on_facebook -> published`

A definitive API validation/authentication error may transition to
`failed`. A network timeout after request transmission should transition
to `unknown`, unless the backend can prove no request was sent.

## 8. Publishing modes

### 8.1 Local publishing

1.  Scheduler queries due `pending` posts with `publish_mode = 'local'`.
2.  Claim one post atomically in a SQLite transaction.
3.  Create a `publish_attempts` record.
4.  Download and validate media if present.
5.  Call Meta Graph API to publish.
6.  On confirmed success, save Facebook post ID and `published_at`.
7.  Update the Google Sheet's managed output fields.
8.  On definitive failure, save `failed`.
9.  On ambiguous timeout/network failure, save `unknown` and require
    reconciliation/manual review.

The computer must be awake and online at the scheduled time. If it was
asleep or offline, the scheduler should process overdue local posts
after restart. The default policy should be **publish as soon as
possible after recovery**, with a configurable maximum lateness window.
If a post is too late, move it to `needs_review` rather than publishing
unexpectedly.

### 8.2 Facebook-side scheduling

1.  Scheduler finds `pending` posts with `publish_mode = 'facebook'`.
2.  If the scheduled time is outside Meta's accepted scheduling window,
    leave the post pending locally.
3.  When it enters the supported window, claim it atomically.
4.  Upload photo as unpublished media if needed.
5.  Submit the scheduled Page post using the supported Meta Graph API
    parameters.
6.  Save the returned scheduled object ID and transition to
    `scheduled_on_facebook`.
7.  A reconciliation worker checks status later and transitions to
    `published` when confirmed.
8.  Update Google Sheet status to reflect the actual state, using clear
    values such as `Đã lên lịch Facebook` and `Đã đăng`.

Do not hardcode Meta API version or scheduling limits without checking
current official documentation. Make Graph API version configurable and
document the version used. Validate the allowed scheduling window at
runtime or against the selected API version's documented constraints.

### 8.3 Do not double-publish

A post must have exactly one publishing mode at submission time. Once an
external request has been sent, changing its mode must require explicit
cancellation/reconciliation. Never send the same post through both local
and Facebook scheduling.

## 9. Scheduler and worker design

Use persistent polling workers rather than relying on one `setInterval`
callback as the job store.

Suggested initial intervals:

  Worker                                     Interval
  ---------------------------------- ----------------
  Scheduler due-job scan               10--15 seconds
  Google Sheet sync                        60 seconds
  Facebook schedule reconciliation          5 minutes
  Health/status update                     30 seconds

These are configurable defaults, not hard requirements.

### 9.1 Atomic job claiming

Use a SQLite transaction to claim due jobs. The claim must be
conditional on the post still being `pending`. Set status to
`submitting`, assign a unique `lock_token`, and record `locked_at`. This
prevents overlapping worker ticks from claiming the same post.

On startup, inspect stale `submitting` records. Do not blindly reset
them to `pending`: inspect the corresponding attempt. If an external
request may have been sent, move to `unknown` and reconcile.

### 9.2 Retry policy

-   Retry transient failures only when the backend knows the external
    request was not accepted.
-   Do not retry ambiguous timeouts automatically.
-   Use bounded retries with exponential backoff for safe operations
    such as reading Sheets or downloading media.
-   Do not retry permanent errors such as invalid permissions, invalid
    Page ID, invalid content, or unsupported media.
-   Provide a manual "Retry" action only for posts in a confirmed
    safe-to-retry state.
-   Record each attempt.

### 9.3 Reconciliation

For Facebook-scheduled posts, query Meta for the scheduled object or
Page posts using supported API capabilities. Confirm the exact API
fields and permissions before implementing. If the API cannot reliably
confirm publication, show `scheduled_on_facebook` or `unknown` and
provide a manual refresh/check action rather than falsely marking the
post published.

## 10. REST API contract

All routes are under `/api`.

  -------------------------------------------------------------------------
  Method                  Endpoint                  Purpose
  ----------------------- ------------------------- -----------------------
  GET                     `/health`                 Backend health and
                                                    version

  GET                     `/status`                 Integration and worker
                                                    status

  POST                    `/auth/google/start`      Start Google OAuth

  GET                     `/auth/google/callback`   Google OAuth callback

  POST                    `/auth/meta/start`        Start Meta OAuth

  GET                     `/auth/meta/callback`     Meta OAuth callback

  GET                     `/sheets`                 Get configured sheets

  POST                    `/sheets/connect`         Connect spreadsheet

  POST                    `/sheets/sync`            Trigger manual sync

  GET                     `/posts`                  List posts with
                                                    filters/pagination

  GET                     `/posts/:id`              Get post details

  POST                    `/posts/:id/publish`      Manual publish, only if
                                                    safe

  POST                    `/posts/:id/cancel`       Cancel a
                                                    pending/scheduled post
                                                    where supported

  POST                    `/posts/:id/reconcile`    Re-check
                                                    ambiguous/scheduled
                                                    state

  GET                     `/pages`                  Get connected Page

  POST                    `/pages/select`           Select one managed Page

  GET                     `/dashboard`              Dashboard counts and
                                                    upcoming posts

  GET                     `/logs`                   Recent activity logs

  GET                     `/settings`               Read non-secret
                                                    settings

  PATCH                   `/settings`               Update settings
  -------------------------------------------------------------------------

Use Zod schemas for all request and response DTOs. Return consistent
error objects:

``` json
{
  "error": {
    "code": "SHEET_VALIDATION_ERROR",
    "message": "The scheduled_at value is invalid.",
    "details": {
      "row": 4,
      "field": "scheduled_at"
    }
  }
}
```

Never return secrets or raw tokens from any API endpoint.

## 11. Extension screens

Build a simple, functional UI. Avoid over-designing the MVP.

### 11.1 Dashboard

Show: - Backend status: running / disconnected. - Google Sheet
connection status. - Facebook Page connection status. - Counts: pending,
scheduled on Facebook, published, failed, unknown. - Next five scheduled
posts. - Last synchronization time. - Last publishing activity.

### 11.2 Google Sheet setup

Fields: - Spreadsheet URL. - Worksheet/tab name. - Timezone (default
`Asia/Ho_Chi_Minh`). - Connect / validate button. - Sync now button. -
Last sync result.

### 11.3 Facebook setup

-   Connect Facebook button.
-   Show authorized account and selected Page.
-   Show granted permissions.
-   Show token status without exposing token material.
-   Disconnect/re-authorize action.

### 11.4 Post management

Table columns: - Scheduled time. - Title. - Content preview. - Image
thumbnail (if available). - Publish mode. - Status. - Last error. -
Actions appropriate to state.

Filters: - All. - Pending. - Scheduled on Facebook. - Published. -
Failed. - Unknown / needs review.

### 11.5 Settings

-   Google sync interval.
-   Scheduler interval.
-   Default publishing mode.
-   Timezone.
-   Maximum local publishing lateness.
-   Start backend on Windows login (setup guidance or installer-managed
    setting).

## 12. Authentication and external service setup

### 12.1 Google

Use Google OAuth 2.0 with the minimum required Sheets scope. Prefer a
scope that allows access only to spreadsheets the user can access, such
as `https://www.googleapis.com/auth/spreadsheets`. Use a secure OAuth
flow with PKCE where supported and validate the OAuth `state` parameter.

The user must authorize the app. Do not make a private spreadsheet
public merely to simplify implementation.

Document: - Google Cloud project creation. - Enabling Google Sheets
API. - OAuth consent screen configuration. - Desktop/local redirect URI
approach. - Required scopes. - Test users and production verification
considerations.

### 12.2 Meta

Use Meta OAuth and official Graph API endpoints. The user must have
appropriate access to the Facebook Page.

Potential permissions include: - `pages_show_list` -
`pages_read_engagement` - `pages_manage_posts`

Actual permission requirements, app mode, App Review, business
verification, and access level depend on Meta's current policies and the
app's use case. Verify these against official Meta documentation before
implementation and before production use.

Document: - Meta Developer App creation. - Facebook Login setup. -
Redirect URI configuration. - Required permissions. - Development mode
limitations. - App Review requirements. - Page token acquisition and
renewal/re-authorization handling. - Graph API version configuration.

Do not scrape Facebook, store user passwords, or automate the Facebook
website UI.

## 13. Windows runtime and packaging

For MVP:

1.  Backend runs as a separate Node.js process.
2.  Provide `dev`, `build`, `start`, and `install-startup` scripts.
3.  Use Windows Task Scheduler to start the backend at user logon.
4.  Store database and logs under `%LOCALAPPDATA%\\FacebookPublisher\\`.
5.  Backend binds to `127.0.0.1`.
6.  Extension checks `/api/health` and shows a clear message if the
    backend is not running.
7.  Closing Chrome must not stop the backend.
8.  Provide a stop command and a safe shutdown procedure.

Do not implement a Windows Service in the first MVP unless a real
requirement emerges. A per-user background process is simpler and avoids
service-account access complications for OAuth credentials.

For release packaging, test on a clean Windows 10/11 machine. Include: -
Backend runtime or bundled runtime. - Database migrations. -
Configuration bootstrap. - Startup task setup/removal. - Logs and
troubleshooting instructions. - Extension installation instructions.

## 14. Testing strategy

### Unit tests

-   Parse Google Sheets URL.
-   Normalize spreadsheet rows.
-   Parse dates and timezone correctly.
-   Validate publish mode and required fields.
-   Calculate content hash.
-   State transition validation.
-   Scheduler due-job selection.
-   Retry classification.

### Integration tests

Use mocked Google and Meta clients: - Connect and sync a spreadsheet. -
Insert and update post records. - Claim a due job atomically. - Simulate
successful text publishing. - Simulate successful image publishing. -
Simulate Meta validation failure. - Simulate network timeout after
request transmission. - Verify ambiguous requests become `unknown`. -
Verify Sheet status updates. - Verify duplicate rows are rejected. -
Verify duplicate scheduler ticks do not publish twice.

### Manual end-to-end tests

1.  Connect one test Google Sheet.
2.  Connect one test Facebook Page.
3.  Publish one text post immediately.
4.  Publish one image post immediately.
5.  Schedule one local post for a few minutes later.
6.  Submit one Facebook-side scheduled post.
7.  Close Chrome and verify local publishing continues.
8.  Restart backend and verify pending jobs recover.
9.  Simulate network loss and verify no unsafe automatic retry.
10. Put Windows to sleep and verify overdue-job policy after wake.

Never use a production Page for automated tests without explicit user
approval.

## 15. MVP scope and out of scope

### Included in MVP

-   One Google Spreadsheet.
-   One worksheet/tab.
-   One Facebook Page.
-   Google OAuth.
-   Meta OAuth.
-   Text-only posts.
-   Single-image posts.
-   Local scheduled publishing.
-   Facebook-side scheduled publishing.
-   SQLite persistence.
-   Chrome Extension dashboard and settings.
-   Sheet status updates.
-   Logs and error handling.
-   Windows startup integration.

### Out of scope for MVP

-   Multiple Facebook Pages.
-   Multiple Google Sheets.
-   Multiple images per post.
-   Video publishing.
-   Instagram publishing.
-   AI caption generation.
-   Analytics and engagement reporting.
-   Team roles and multi-user access.
-   Cloud hosting or remote control.
-   Browser automation / Facebook UI scraping.

## 16. Implementation milestones

Build in this order. Each milestone must be runnable and tested before
moving on.

### Milestone 1 --- Monorepo and backend foundation

-   Initialize pnpm workspace.
-   Configure TypeScript strict mode.
-   Create shared package.
-   Create Fastify backend.
-   Add health endpoint.
-   Configure Pino logging.
-   Add SQLite and Drizzle.
-   Create migrations for all core tables.
-   Add configuration validation.

**Acceptance:** Backend starts on Windows and `/api/health` returns
healthy status.

### Milestone 2 --- Google Sheets

-   Configure Google OAuth.
-   Implement OAuth state validation and secure token storage.
-   Parse spreadsheet URL.
-   Read configured worksheet.
-   Validate required headers and rows.
-   Upsert posts into SQLite.
-   Update managed status columns by `post_key`.
-   Add sync run history.

**Acceptance:** A test spreadsheet can be connected, imported, and
updated.

### Milestone 3 --- Meta integration

-   Configure Meta OAuth.
-   Retrieve accessible Pages.
-   Select one Page.
-   Store Page token securely.
-   Implement text publishing.
-   Implement single-image publishing.
-   Persist attempt records and Facebook IDs.

**Acceptance:** A user-authorized test Page receives a text post and an
image post through Graph API.

### Milestone 4 --- Local scheduler

-   Implement atomic job claiming.
-   Implement due-job worker.
-   Implement local publishing.
-   Implement stale-job recovery.
-   Implement `failed` versus `unknown` handling.
-   Update Sheet after confirmed results.

**Acceptance:** A post is published at its scheduled time while Chrome
is closed and backend is running.

### Milestone 5 --- Facebook-side scheduling

-   Verify current Meta scheduling API behavior and supported time
    window.
-   Implement unpublished image upload if needed.
-   Submit scheduled post.
-   Store scheduled object ID.
-   Implement reconciliation.
-   Update Sheet to show scheduled and published states.

**Acceptance:** Facebook accepts a scheduled post and it is later
confirmed published.

### Milestone 6 --- Chrome Extension

-   Create WXT React extension.
-   Implement secure backend pairing.
-   Implement Dashboard.
-   Implement Sheet setup.
-   Implement Facebook Page setup.
-   Implement post list and filters.
-   Implement settings and logs.
-   Add loading, empty, error, and disconnected states.

**Acceptance:** The user can operate the MVP through the extension
without using backend APIs manually.

### Milestone 7 --- Windows deployment and hardening

-   Add startup task setup.
-   Add safe shutdown.
-   Add database backup/export.
-   Add log rotation.
-   Test port conflicts.
-   Test clean-machine installation.
-   Write setup and troubleshooting docs.

**Acceptance:** A non-developer can install and run the MVP by following
the README.

## 17. Cursor AI implementation instructions

Cursor should treat this document as the source of truth for the
project.

Follow these instructions:

1.  First inspect the repository. If it is empty, scaffold the monorepo
    described above.
2.  Before writing large amounts of code, create:
    -   `docs/architecture.md`
    -   `docs/implementation-plan.md`
    -   `docs/decisions.md`
3.  Implement one milestone at a time. Do not attempt to generate the
    entire application in one pass.
4.  At the end of each milestone:
    -   Run formatting and linting.
    -   Run TypeScript type checks.
    -   Run automated tests.
    -   Fix all errors.
    -   Update README and implementation plan.
5.  Use dependency injection for Google and Meta clients so tests can
    mock external APIs.
6.  Keep API route handlers thin. Put business logic in services.
7.  Use shared Zod schemas and TypeScript types between extension and
    backend where appropriate.
8.  Never place OAuth secrets, access tokens, or private keys in the
    extension bundle, source control, logs, or plaintext settings.
9.  Never silently mark a post as published unless the result is
    confirmed.
10. Never automatically retry an ambiguous Meta publishing request.
11. Do not invent Meta API endpoints, permissions, parameters, or
    scheduling constraints. Verify them against current official
    documentation and record the Graph API version used.
12. If a required external credential is unavailable, implement the
    integration interface and mocked tests, document the exact setup
    needed, and continue with other work. Do not hardcode fake
    production credentials.
13. Do not implement out-of-scope features until the MVP acceptance
    criteria pass.
14. Prefer small, maintainable modules over a monolithic implementation.
15. Provide clear developer setup instructions and `.env.example`
    containing placeholders only.

### Definition of done

The MVP is complete only when:

-   The backend runs independently on Windows 10/11.
-   The extension can securely connect to the backend.
-   Google Sheets can be read and updated.
-   One Facebook Page can be authorized.
-   Text and single-image posts can be published.
-   Both local and Facebook-side scheduling work.
-   Closing Chrome does not stop the backend.
-   State survives backend restarts.
-   Ambiguous publishing outcomes are handled safely.
-   The Sheet reflects confirmed publishing states.
-   Tests pass and setup documentation is complete.

## 18. Official documentation references

Use official documentation and verify current versions during
implementation.

-   WXT: https://wxt.dev/
-   Chrome Extensions service worker lifecycle:
    https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle
-   Google Sheets API: https://developers.google.com/sheets/api
-   Google OAuth 2.0:
    https://developers.google.com/identity/protocols/oauth2
-   Meta Graph API: https://developers.facebook.com/docs/graph-api/
-   Meta Pages API: https://developers.facebook.com/docs/pages/
-   Meta permissions reference:
    https://developers.facebook.com/docs/permissions/
-   Fastify: https://fastify.dev/
-   Drizzle ORM: https://orm.drizzle.team/
-   Zod: https://zod.dev/
-   Vitest: https://vitest.dev/

------------------------------------------------------------------------

## Final architecture decision

**Build a Chrome Extension + local Node.js backend hybrid application.**

The extension is the control panel. The backend is the durable scheduler
and integration engine. Google Sheets is the content planning interface.
SQLite stores operational state. Meta Graph API performs publishing.

Implement local publishing first, then Facebook-side scheduling, then
the extension UI. This sequence validates the riskiest business
capability early and avoids spending time on UI before confirming that
the required Meta permissions and publishing flows are available.
