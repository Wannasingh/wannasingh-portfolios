# CLAUDE.md - Developer Guide

This guide outlines common development commands, test commands, and coding standards for the Wannasingh Portfolio project.

## Development Commands

* **Start Development Server**: `npm run dev` (runs `infisical run --env=dev -- next dev`; needs `infisical login` once)
* **Build Project**: `npm run build`
* **Start Production Server**: `npm run start`
* **Format Code**: `npm run format` (Runs Prettier)
* **Lint Code**: `npm run lint` (Runs ESLint)

## Testing Commands

Jest is gone; never add it back.

* **Web unit tests (Vitest, jsdom)**: `npm test`, `npm run test:watch`, `npm run test:coverage`. Files `src/**/*.test.ts(x)`; import `describe/it/expect/vi` from `vitest` (globals are off); shared mocks in `vitest.setup.ts`.
* **Rust**: `cd backend && cargo test` runs unit tests, `rstest` tables (`crates/domain/tests/parsers.rs`), `proptest` properties (`crates/domain/tests/properties.rs`) and HTTP contract tests with `insta` snapshots (`crates/api/tests/contract.rs`, snapshots in `crates/api/tests/snapshots/`; CI runs with `INSTA_UPDATE=no`, so a changed snapshot fails until it is reviewed and committed).
* **Rust against real MariaDB (testcontainers)**: `cargo test -p portfolio-api --test mariadb -- --include-ignored` (needs Docker; builds MariaDB 12.3 from `database/mariadb/*.sql` and drives the router through every procedure). Jenkins runs it every build.
* **Mutation testing**: `cargo mutants` (config `backend/.cargo/mutants.toml`, domain + application); Jenkins on `develop`/`main`, survivors mark the build UNSTABLE.
* **Browser E2E (Playwright)**: `e2e/` (own `package.json`, pinned image `e2e/Dockerfile`); `E2E_BASE_URL=... npm run test:e2e`. **Load (k6)**: `load/blog.js` with `BASE_URL`. **DAST (ZAP baseline)**: rules in `zap/rules.tsv`. All three run in Jenkins against a throwaway stack (`scripts/ci/ci-stack.sh`: internal network, tmpfs MariaDB, random passwords), never against staging or prod.

## Jira Workflow (PF)

* **System of record**: Jira project `PF` on `https://sarankhtn.atlassian.net` (Workstreams PF-1 platform, PF-2 Redis/RabbitMQ, PF-3 blog merge, PF-4 Jira integration).
* **No PF key, no implementation**: before changing code, find the PF issue for the work or create one under the right Workstream. Every branch name and commit message references it (e.g. `feature/PF-12-oracle-blog-data`, `feat: ... (PF-12)`).
* **Deploy (PF-26)**: `develop` → staging (Osaka), `main`/`release/*` → manual approval → prod (Singapore). Pipeline order: secret scan of the whole git history (trufflehog, fails on verified or unverifiable secrets) → shellcheck of `scripts/ci/*.sh` → unit tests + `npm audit --omit=dev --audit-level=high` + `cargo audit` → SonarQube → build both images → Trivy (fixable HIGH/CRITICAL vulnerabilities or any secret in a layer fail) → in parallel: testcontainers suite, Playwright + k6 + ZAP on the throwaway stack, cargo-mutants → push (main/develop/release only) → deploy. Feature branches run everything up to the push. Two images: `wannasingh-portfolio` (Next.js, `Dockerfile`) and `wannasingh-portfolio-api` (Rust, `backend/Dockerfile`, build context = repo root, allow-list in `backend/Dockerfile.dockerignore`). Every base and tool image is pinned by digest: bump tag and digest together. Compose (`docker-compose.staging.yml` / `.prod.yml`) runs `api` (no host port, read-only root, all caps dropped) and `portfolio` (loopback `:3021` staging / `:3020` prod). Next.js reaches the API as `http://api:8080`, fixed at image build (`BACKEND_URL` build arg) because rewrites are baked in. Credential handling: credentials exist only in the `withCredentials` block that uses them, in single-quoted `sh` with `set +x`; nothing secret is ever a command-line argument (`docker login --password-stdin`, Infisical reads `INFISICAL_UNIVERSAL_AUTH_CLIENT_ID/SECRET` and `INFISICAL_TOKEN` from the environment); values reach the host base64-wrapped inside the script on ssh stdin (`deployTo` in the Jenkinsfile → `scripts/ci/remote-deploy.sh`), so no value can break out of its quoting. The deploy exports Infisical `/` for Next.js and `/` + `/Google_Auth` + `/R2` for the API into `mktemp` 0600 files (removed right after `up`), refuses to run if R2 or OAuth keys show up in the Next.js file, refuses to start without `MARIADB_URL`, `JWT_SECRET`, `PUBLIC_BASE_URL` and the four R2 keys, and fails if `/api/v1/health` (through Next.js) is not 200. Migrations are not run by Jenkins: apply new `database/mariadb/0xx_*.sql` on the staging primary and the prod Galera node by hand (dump first) before merging the code that needs them.
* Jenkins comments the build result, image tag and deploy target on every PF issue referenced by the build's commits (`scripts/ci/report_build_to_jira.py`).

## Coding Standards & Rules

* **Configuration (Infisical only)**:
  * All configuration and secrets come from Infisical project `Wannsingh-Portfolio` (`https://infisical.tail3c81d5.ts.net`, envs `dev` / `staging` / `prod`). Never create a `.env` file.
  * Run anything that needs config through `infisical run --env=<env> -- <command>` (`npm run dev` already does this). Jenkins deploys with `infisical export` into a temporary 0600 file that is deleted after `docker compose up`.
* **Database (MariaDB)**:
  * MariaDB 12.3, same topology as Learian: prod on Galera `sg_osaka` through the Singapore host socket; staging/dev on the Osaka primaries (`:3316` / `:3317`) with Singapore replicas. Database name `wannasingh_portfolio`.
  * `MARIADB_URL` is the primary (writes + admin reads), `MARIADB_REPLICA_URL` (dev/staging only) serves public reads.
  * Schema and seed live in `database/mariadb/`, provisioning scripts in `deployment/mariadb/`. Apply DDL on the primary only, never on a replica. `database/legacy-postgres/` is history only.
  * **Stored procedures only** (`007_stored_procedures.sql`): the Rust API never sends inline SQL; every read and write is `CALL sp_*` (`SQL SECURITY INVOKER`, views `v_blog_post_cards` / `v_blog_comment_rows` share the joins). Call them through `infrastructure/src/procedure.rs` (`Proc::call("sp_x").bind(..)`): it binds values into `@pf_n` with a prepared `SET`, then runs the `CALL` over the text protocol, because MariaDB gives no result columns for a prepared `CALL`. New logic = a new or changed procedure in a new numbered migration. `portfolio_app` needs `EXECUTE` (granted on the primary), `portfolio_read` `SELECT, EXECUTE` (granted on the replica). Only the health ping `SELECT 1` stays inline.
  * SQL uses `?` placeholders and backtick identifiers; MariaDB has no `UPDATE ... RETURNING`, so write then read back by id. Array columns are JSON.
* **Database Client Usage**: 
  * Do **NOT** use `supabase` packages or clients.
  * Use the query builder client `db` imported from `@/app/lib/api-client`.
  * Use the admin client `dbAdmin` imported from `@/app/lib/admin-client`.
* **Asset Loading**: Always wrap dynamic project, profile, and media URLs in `resolveImageUrl` (from `@/app/lib/storage-utils`) so uploads (`/media/...`, served by the Rust API) and files in `public/` resolve to same-origin paths.
* **Typing**: Enforce strict TypeScript typing. Avoid using `any`; define explicit interfaces in `api-client.ts` or corresponding TS files.
* **Component Styling**: Styled using Vanilla CSS inside dynamic Tailwind CSS frameworks.

## Frontend Architecture (atomic design, conventional folder names)

Layers follow atomic design, but folders use the names the Next.js/React community uses. Never create folders named `atoms`, `molecules`, `organisms` or `templates`.

| Layer | Folder | What goes there |
|---|---|---|
| Atoms & molecules | `src/components/ui/` | shadcn primitives plus small shared building blocks (`Kbd`, `StatusDot`, `Overline`, `TextLink`, `Badge` variants, `DescriptionList`, `SectionTable`, `Field`, `TagFilter`, `UserAvatar`, loading/error/empty states). No data fetching, no domain types. |
| Templates | `src/components/layout/` | `AppShell` (content + bottom command bar), `SiteNav`, `IconLink` / `IconButton` / `BarDivider`, `ThemeMenu`, `PageColumn` / `PageHeader`, clock. |
| Providers | `src/components/providers/` | React context providers that wrap the app. |
| Organisms (by domain) | `src/features/<domain>/` | `auth`, `blog`, `portfolio`, `profile`, `contact`, `home`, `terminal`, `admin`. Each holds its page component, its sections, and its data access (`api.ts`, `api.server.ts` for server-only reads). |
| Pages | `src/app/**/page.tsx` | Routes only: metadata plus rendering one feature page. No UI logic. |
| Shared logic | `src/hooks/`, `src/lib/` | `useAsync`, `useActiveSection`, `useIsMobile`; `lib/format.ts` (dates, indexes, URLs), `lib/api/*` (Rust API client), `lib/themes.ts`. |

Rules:
* **No duplicate components.** Before writing markup, check `components/ui` and `components/layout`. If the same piece appears twice, extract it there (or extend a variant, e.g. `Badge`) and use it in both places.
* Features may import from `components/*`, `hooks`, `lib` and other features' `api.ts`; `components/*` never import from `features/*`.
* Data for one domain is read in one place (`features/<domain>/api.ts`), never queried inline in a page or another feature.
* Formatting (dates, years, padding, URL checks) goes through `lib/format.ts`.
* File names are kebab-case; one exported component per concern.
* Tailwind scans `src/app`, `src/components`, `src/features`, `src/hooks` and `src/lib`. A new top-level source folder must be added to `content` in `tailwind.config.ts`, or its classes are silently dropped.
* Navigation: there is no header or sidebar. The site is one page (`/` with `#work`, `#about`, `#contact`) plus `/blog`; the icons live on the right of the command bar, with the account icon last. `/portfolio`, `/about` and `/hire-me` redirect to the sections.

## Backend (Rust, clean architecture) — `backend/`

Cargo workspace; dependencies point inward only (`api` → `infrastructure` → `application` → `domain`).

| Crate | Folder | What goes there |
|---|---|---|
| `portfolio-domain` | `crates/domain` | Entities and value objects (`User`, `Email`, `Username`, `Password`, `Role`), validation, `FieldErrors`. No I/O, no frameworks. |
| `portfolio-application` | `crates/application` | Use cases (`AuthService`) and the ports they need (`UserRepository`, `PasswordHasher`, `TokenService`, `Clock`). Unit-tested with in-memory fakes. |
| `portfolio-infrastructure` | `crates/infrastructure` | Adapters: config from env, MariaDB pools (`Database::primary()` for writes and read-your-writes, `reader()` for replica reads), sqlx repositories, Argon2id hasher (verifies legacy PBKDF2 `salt:hash` and re-hashes on login), HS256 JWT. |
| `portfolio-api` | `crates/api` | axum routes under `/api/v1`, extractors (`ApiJson`, `SignedIn`, `Admin`), error mapping, and `main.rs` as the composition root. |

* **Run on dev**: `cd backend && COOKIE_SECURE=false infisical run --env=dev --path=/ --path=/Google_Auth --path=/R2 -- cargo run -p portfolio-api` (listens on `127.0.0.1:8080`; Next.js rewrites `/api/v1/*` there). Rust lives at `/opt/homebrew/opt/rustup/bin`.
* **Check**: `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` — clippy must be warning-free.
* **Config** (Infisical): `MARIADB_URL` (required; `mariadb://` or `mysql://`, `?socket=` for prod Galera), `MARIADB_REPLICA_URL` (optional), `JWT_SECRET` (required, ≥ 32 chars). Optional: `API_BIND_ADDR`, `SESSION_TTL_DAYS` (7), `COOKIE_SECURE` (true), `DB_MAX_CONNECTIONS` (10), `LOG_FORMAT=json`, `RUST_LOG`, `ADMIN_EMAILS`. Google sign-in: Infisical folder `/Google_Auth`, key `web` = the OAuth client JSON downloaded from Google Cloud (one client per env, project `wannasingh`), or `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` and `PUBLIC_BASE_URL` (default `http://localhost:3000`); the redirect URI registered in Google Cloud Console must be exactly `PUBLIC_BASE_URL/api/v1/auth/google/callback`.
* **Google sign-in**: `GET /api/v1/auth/google/start?next=` → Google → `/auth/google/callback` (authorization code + PKCE + signed state cookie). A signed-in caller links Google to their account; otherwise the linked account signs in, a verified e-mail links to its existing account, or a password-less account is created. Accounts live in `users`, provider links in `user_identities` (`database/mariadb/004_oauth_identities.sql`).
* **Blog** (`database/mariadb/005_blog_engagement.sql`): public `GET /blog/categories`, `/blog/featured` (newest post with `featured`, else the newest; the /blog hero), `/blog/posts?cursor&limit&category&q` (published only, replica; keyset pages `{items, next_cursor}` — pass `next_cursor` back as `cursor`, `null` on the last page, max 50), `/blog/posts/{slug}` (drafts only for admins; `previous`/`next` neighbours). Public: `POST /blog/posts/{slug}/share` (`{channel}` = copy | native | x | linkedin | facebook | reddit | hackernews | email; `008_post_shares.sql`): counted once per reader and channel — the reader is the signed-in user or the anonymous HttpOnly `wsh_reader` cookie (path `/api/v1/blog`), stored only as a labelled SHA-256; answers `{share_count}` read back from the table. Every count the UI shows (likes, comments, shares) is the database's: like/share calls return the stored total and the comment list is re-read after each change. Signed in: `POST|DELETE /blog/posts/{slug}/like`, `GET|POST /blog/posts/{slug}/comments` (`{text, parent_id?}`), `PUT|DELETE /blog/comments/{id}` (edit own; delete own or any as admin), `POST|DELETE /blog/comments/{id}/like`. Replies are one level deep (a reply to a reply joins its root); a deleted comment with live replies stays as a placeholder with no text or author. Editor: `/admin/blog/posts[/{id}]`, `/admin/blog/categories[/{id}]` (Admin only). Post bodies are Markdown (GFM via remark-gfm: tables, strikethrough, task lists) rendered by react-markdown with no raw HTML. Public URLs are `/blog/<slug>` (`006_post_slugs.sql`: title words + 8 random hex, so posts cannot be enumerated; the slug follows the title while a draft and is fixed once published); numeric ids appear only in admin routes. A missing post is a real 404. Editing or deleting a post deletes uploads it no longer references.
* **Media (R2)**: one private bucket per env — dev `wannasingh-dev`, staging `wannasingh-staging`, prod `wannasingh` — with no public URL, custom domain or CORS. Infisical per env, all in the `/R2` folder: `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (only the Rust API reads it; the backend deploy must export `/`, `/Google_Auth` and `/R2`; never give it to the Next.js container) from an R2 API token with **Object Read & Write on that one bucket only** (never "all buckets", never Admin). Without the keys the API starts and uploads answer 503. Admins upload with `POST /api/v1/admin/uploads` (multipart `file`, `folder` = blog | projects | avatars; JPEG/PNG/WebP/GIF/AVIF detected from the bytes, SVG refused, 10 MB max); files are stored as `<folder>/<yyyy>/<mm>/<random>.<ext>` and served by `GET /api/v1/media/{key}` (Next.js rewrites `/media/*`) with immutable caching, `nosniff` and a sandbox CSP. Store the returned `/media/...` path; `resolveImageUrl` passes it through. The old public `portfolio` bucket, `media.wannasingh.dev` and the `/media-assets` proxy were deleted (Dec 2026); the legacy admin pages upload through `uploadImage` → this API too.
* **Security**: Next.js sends CSP (`frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`), nosniff, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy, COOP and (prod) HSTS on every page; `/admin/*`, `/account`, `/login`, `/signup` add `no-store` + `noindex`. `src/middleware.ts` sends `/admin/blog` and `/account` to `/login` without a session cookie (the API still checks every call). The API answers `no-store`, nosniff, DENY and `no-referrer` by default. 8 wrong passwords for one e-mail lock it for 15 min (429). Google never attaches itself to an existing *password* account by e-mail (`oauth_email_in_use`): sign in with the password and link Google from `/account`. `ADMIN_EMAILS` (Infisical, comma-separated) makes those Google-verified e-mails admin on sign-in; password sign-ups never qualify. Roles are read from the database on every signed-in request (`AuthService::live_session`), so promoting or demoting someone takes effect immediately; the role inside the JWT is not trusted. Never list secrets under `env:` in `next.config.ts` (it inlines them into the build).
* **Blog v2** (`009_blog_v2.sql`, PF-25):
  * **Media**: each post has up to 5 media items in `blog_post_media` (image | video | youtube, in order, with natural width/height). `image` in API bodies is the first image. Images are uploads (`/media/<key>`) or https URLs; videos are uploads only (MP4/WebM, 100 MB); YouTube is stored as the video id and played from `youtube-nocookie.com` (the only `frame-src`). Media is never cropped (`object-contain`, letterboxed). `/media/*` answers byte ranges (206) for video seeking.
  * **Carousel**: `blog_posts.featured_rank` (1 = first slide, max 8). `GET /blog/featured` → `{items}` (featured published posts in order, else the newest one); `PUT /admin/blog/featured {post_ids}` sets the order. The admin post list renders the carousel and feed cards exactly as /blog does, with feature/reorder controls.
  * **Taxonomy**: sub-categories one level deep (`blog_categories.parent_id`; filtering by a parent includes its children). Series (`blog_series`, numbered as part | chapter | episode) with `series_position` per post; the post page lists every part. Long posts get a contents list from their `##`/`###` headings.
  * **Views**: `POST /blog/posts/{slug}/view` counts once per reader per day (`blog_post_views`, hashed reader key like shares), stored in `blog_posts.view_count`.
  * **Reposts**: `POST|DELETE /blog/posts/{slug}/repost` (signed in, published only); profiles at `/u/<username>` (`GET /users/{username}`, `GET /users/{username}/reposts?cursor`).
  * **Reports**: `POST /blog/posts/{slug}/report` and `/blog/comments/{id}/report` (`{reason, note?}`, once per person per target, not your own). Admin queue `/admin/blog/reports` (`GET /admin/blog/reports?status`, `/count`, `PUT /admin/blog/reports/{id} {action: dismiss | remove_comment | unpublish_post}`); acting closes every open report on the same target.
  * **Comments** are Markdown (≤ 5000 chars), rendered like posts but without images or headings; the composer has a preview.
* **Blog editor**: `/admin/blog` (Admin role, Rust session, site shell). The old db-gateway `/admin/*` pages keep their own layout but use the same sign-in: `src/app/lib/admin-session.ts` asks the Rust API (`/auth/me`) for the Admin role, so db-gateway writes, `/api/auth/me` and `RequireRole` in `admin/layout.tsx` all trust only that (the old `admin_emails` password `session` cookie is still accepted during migration). `/admin/login` only explains this; `src/middleware.ts` guards every `/admin/*` path except it.
* **Touch targets**: small text controls get the `hit-area` class (globals.css) so taps reach ≥ 24px without changing the look; don't put it inside a `truncate`/`overflow-hidden` parent (that clips it — use `overflow-x-clip`).
* **Contract**: matches `src/lib/api/endpoints.ts` / `types.ts`. Errors are always `{ "error": { "code", "message", "fields"? } }`; 401 not signed in, 403 not allowed, 409 duplicate, 422 validation. The session is the HttpOnly `wsh_session` cookie.
* **Rules**: handlers stay thin (parse → call a use case → map the result); SQL lives only in `infrastructure`; never log secrets (`Config` and `Password` redact themselves in `Debug`); auth reads go to the primary.
