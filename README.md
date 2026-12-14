# Personal connected workspace

A self-hosted Notion-like web workspace built with React, Express and SQLite. Designed for personal use, with an optional second account. No billing, Marketplace, enterprise administration or native companion app is required.

## Run with Docker

1. Copy `.env.example` to `.env.local`. Set a unique password (12+ characters), `JWT_SECRET` (32+ random characters), and a separate random `TOKEN_ENCRYPTION_KEY` if connecting Google Calendar. Generate secrets with `openssl rand -hex 32`.
2. Run `docker compose --env-file .env.local up --build`.
3. Open http://localhost:3000 and log in with `USER1_NAME` / `USER1_PASS`.

SQLite and uploads persist in the `sqlite_data` volume. Stop with `docker compose --env-file .env.local down`; deleting the volume deletes your workspace. Back up existing data before upgrading: migrations run automatically at startup. Existing account passwords are preserved; change them in Settings.

The backend port is bound to loopback by default. Use HTTPS and set `PUBLIC_APP_URL`, `GOOGLE_REDIRECT_URI` and `COOKIE_SECURE=true` when exposing the app outside your machine. Keep frontend and API on the same origin through the included nginx proxy. Public sharing intentionally exposes a page and inheriting descendants to anonymous readers; disable parent inheritance on a child to restrict it.

The upstream repository tracks a legacy `.env`. Use fresh credentials in `.env.local` and rotate any active credentials that were committed. The backend reads `backend/.env` for local development or receives its environment from Compose.

## Sign in with Google

Create a Google OAuth **Web application** client for the workspace and configure its approved users in Google Cloud. Set `GOOGLE_SIGNIN_CLIENT_ID` and `GOOGLE_SIGNIN_CLIENT_SECRET` on the server. The authorized redirect URI is your `PUBLIC_APP_URL` plus `/api/auth/google/callback`. Set the public URL to your reachable HTTPS workspace origin and use `COOKIE_SECURE=true`. Google sign-in can also be configured for a loopback development origin on the same computer. Keep authorization query strings out of proxy access logs.

Sign in with your existing workspace password once, then select **Settings → Google sign-in → Link Google account**. Confirm your workspace password, choose your account in your normal browser and paste the one-time code back into the app. You can then use **Continue with Google** from any client pointed at this same server. Link a different Google account to each workspace account so existing pages and sharing grants stay with their owners.

Set `WORKSPACE_OPEN_SIGNUP=true` to show **Sign up** for new email and password accounts and let any verified Google account sign up through **Continue with Google**. Existing private servers can instead leave open signup off and use `GOOGLE_SIGNIN_SIGNUP_EMAILS` as a comma-separated list of Google-hosted addresses eligible to sign up. Restart the server after changing either setting. To keep your existing pages and permissions, use **Link Google account** from the existing account first.

New accounts start with private pages. Share a page with another account through **Share settings → Direct access**. The legacy **Shared** page setting still grants access between preconfigured workspace members. Browser and installed-app sign-in save a 30-day session on the device. Signing out ends that device's session. Sign in once on each device using the same workspace server. To use the server from different networks, configure the same reachable HTTPS server address on each device. Google sign-in requests identity and email only. Google Calendar uses separate credentials and permissions.

## Install on Mac and Windows and share pages

Run one workspace server that both computers can reach at the same HTTPS address. If you use it from different networks, use an always-on host or a private network connection to the host. Each client connects to the same server and its SQLite volume.

1. Set `USER2_NAME` and `USER2_PASS` in the ignored `.env.local` to provision the second account, then start or restart the backend. Each person uses a separate login.
2. Open the workspace URL in Safari on Mac and choose **Share → Add to Dock**. In Microsoft Edge on Windows, open **Settings and more → More tools → Apps → Install this site as an app**. The workspace also has installation instructions in **Settings → Desktop app**.
3. Open a page and choose **Share → Direct access**. Select the other account, grant **Can edit**, and give them the page URL. They can edit after signing in. Pages are private by default.
4. When both editors are online, clean views pick up changes automatically. Edits to separate blocks merge on save. Overlapping changes show a conflict with an option to download the unsaved draft.

The installed web app uses your hosted workspace. Content in official Notion stays in its own workspace. To edit an official Notion page together, invite the other Notion account to that page with **Can edit** from its Share menu.

[Install a Safari web app](https://support.apple.com/en-us/104996) · [Install an Edge web app](https://support.microsoft.com/en-us/edge/install-manage-or-uninstall-apps-in-microsoft-edge) · [Notion sharing permissions](https://www.notion.com/help/sharing-and-permissions)

## What is included

- Pages and nested pages, page mentions/backlinks, public reading, inherited access, locking, archive, Trash/restore, fonts/width/cover positioning and page duplication.
- Rich text and nested blocks, callouts, quotes, equations, files/media, tables, code highlighting, table of contents, synced blocks, undo/redo, retryable saves and revision conflicts that preserve the draft.
- Database item pages with typed properties; reciprocal relations, rollups, bounded formulas, linked sources, independent saved views, nested filters, multiple sorts, templates and authenticated personal forms.
- Table, board, calendar, list, gallery, timeline, chart, map, feed and dashboard layouts. Timeline edits date ranges; map displays stored coordinates, with no geocoding service required.
- Threaded comments, resolution/reactions, content search, stable block anchors in history, upload access checks, export and import.
- Google Calendar reading and explicit publishing of a dated database item to a dedicated app-created calendar.

See [implementation status](docs/implementation-status.md) for supported workflows and remaining gaps.

## Google Calendar setup

1. In Google Cloud, create/select a project, enable the Google Calendar API, and configure an OAuth consent screen. For an app in testing, add your Google account as a test user.
2. Create an OAuth **Web application** client. Add the exact redirect URI, for example `http://localhost:3000/api/calendar/callback`. For hosted use, use the HTTPS workspace origin.
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `PUBLIC_APP_URL` and `TOKEN_ENCRYPTION_KEY` on the backend, then restart it. Keep the encryption key stable across restarts.
4. Open **Settings → Google Calendar → Connect**, sign in and grant consent. **Google Calendar** in the sidebar shows events from your selected calendar and date range (maximum 93 days; 250 events, with a truncation notice).
5. Open a database item with a valid Date property. Under its properties, choose the date and explicitly publish/update it. The app creates a Google calendar named **Personal workspace** on first publish. Repeating the action updates that item's linked event.

Requested scopes read existing events/calendar names and write only app-created calendars. The app does not edit existing calendars or automatically sync in either direction. All-day date ranges use Google's exclusive end date. Timed dates retain their instant and default to a one-hour event when no end is supplied. Disconnect revokes credentials; published Google events remain. Reconnecting resets local event links, so a subsequent publish creates a new dedicated calendar.

[Google Calendar API scope reference](https://developers.google.com/workspace/calendar/api/auth).

Google credentials are encrypted at rest. OAuth state uses a short-lived, user-bound PKCE request. Live OAuth consent and Google API calls must be verified with your own configured project/account; automated tests use mocks and do not contact Google.

## Export, import and backups

Settings downloads `personal-workspace.zip`: structured pages, blocks, properties, rows, source links, saved views, templates, forms, comments and uploads, plus readable text extracts. Passwords, account records, grants and Google tokens are excluded. Import this ZIP through **Import** in the sidebar. It creates new IDs and private copies under the signed-in account, preserves internal connections and reports migration notices.

Notion **Markdown & CSV** ZIP exports are also accepted, including multiline CSV fields, page hierarchy and linked row bodies. Notion exports do not preserve every original type, formula, view or relation; the importer reports this limitation. Standalone CSV files are not accepted. Limits: 100 MB upload/expanded data, 5,000 archive entries and 10,000 CSV rows.

For a full disaster-recovery backup including authentication and encrypted OAuth credentials, stop the containers and back up the entire data volume together with your encryption secrets. Portable workspace export is a content migration format, not a full server backup. Legacy GitHub backups are disabled unless `GITHUB_BACKUP_ENABLED=true`; when enabled, they use a consistent SQLite snapshot and restore only if no local database exists. Use only a private backup repository. Remote backup execution is not part of the automated tests.

## Local development and checks

Use Node.js 22. Native `better-sqlite3` dependencies must be installed with the same Node major used to run the backend.

```sh
npm ci --prefix backend
npm ci --prefix frontend
cp .env.example backend/.env
# Edit backend/.env, then run in separate terminals:
cd backend && npm run dev
cd frontend && npm run dev
```

Vite proxies `/api` to `127.0.0.1:3001`; set `API_PROXY_TARGET` when needed. The production frontend uses nginx on port 3000. Optional AI requires `ANTHROPIC_API_KEY`; no external model call is needed for ordinary page/database use.

```sh
npm test --prefix backend
npm test --prefix frontend
npm run build --prefix frontend
```

Tests use temporary synthetic databases and mocked Google clients. They cover access boundaries, canonical page/row identity, reciprocal relations, rollups/formulas, filters/sorts/pagination, view independence, templates/forms, import/export round trips, OAuth state/encryption, date publishing and editor save-queue failures.

## Build a dashboard

From Home, select **Create dashboard** to open a full-width page with three empty columns. To arrange any existing page, select **Add block → Columns**. Use **Layout** to adjust the proportions, drag the handles to resize, or use the arrow keys on a focused handle. Each column accepts ordinary blocks. **Simple table** stores text in the page. **Database view** creates a database or embeds an existing one with its own view settings. New databases created in the dashboard inherit its sharing permissions. Existing databases retain their own permissions.

The page icon picker uses the fully qualified entries and components from [Unicode Emoji 17.0](https://www.unicode.org/Public/17.0.0/emoji/emoji-test.txt). Its [license](frontend/public/UNICODE-LICENSE.txt) is included in the app distribution. Emoji rendering depends on your device.
