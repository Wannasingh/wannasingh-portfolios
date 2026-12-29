# CLAUDE.md - Developer Guide

This guide outlines common development commands, test commands, and coding standards for the Wannasingh Portfolio project.

## Development Commands

* **Start Development Server**: `npm run dev` (runs `infisical run --env=dev -- next dev`; needs `infisical login` once)
* **Build Project**: `npm run build`
* **Start Production Server**: `npm run start`
* **Format Code**: `npm run format` (Runs Prettier)
* **Lint Code**: `npm run lint` (Runs ESLint)

## Testing Commands

* **Run All Tests**: `npm test` (Runs Jest)
* **Run Tests in Watch Mode**: `npm run test:watch`
* **Generate Test Coverage**: `npm run test:coverage`
* **Test Local Storage Bucket Connection**: `npm run test:bucket` (Validates Cloudflare R2 bucket credentials)

## Jira Workflow (PF)

* **System of record**: Jira project `PF` on `https://sarankhtn.atlassian.net` (Workstreams PF-1 platform, PF-2 Redis/RabbitMQ, PF-3 blog merge, PF-4 Jira integration).
* **No PF key, no implementation**: before changing code, find the PF issue for the work or create one under the right Workstream. Every branch name and commit message references it (e.g. `feature/PF-12-oracle-blog-data`, `feat: ... (PF-12)`).
* Jenkins comments the build result, image tag and deploy target on every PF issue referenced by the build's commits (`scripts/ci/report_build_to_jira.py`).

## Coding Standards & Rules

* **Configuration (Infisical only)**:
  * All configuration and secrets come from Infisical project `Wannsingh-Portfolio` (`https://infisical.tail3c81d5.ts.net`, envs `dev` / `staging` / `prod`). Never create a `.env` file.
  * Run anything that needs config through `infisical run --env=<env> -- <command>` (`npm run dev` already does this). Jenkins deploys with `infisical export` into a temporary 0600 file that is deleted after `docker compose up`.
* **Database (MariaDB)**:
  * MariaDB 12.3, same topology as Learian: prod on Galera `sg_osaka` through the Singapore host socket; staging/dev on the Osaka primaries (`:3316` / `:3317`) with Singapore replicas. Database name `wannasingh_portfolio`.
  * `MARIADB_URL` is the primary (writes + admin reads), `MARIADB_REPLICA_URL` (dev/staging only) serves public reads.
  * Schema and seed live in `database/mariadb/`, provisioning scripts in `deployment/mariadb/`. Apply DDL on the primary only, never on a replica. `database/legacy-postgres/` is history only.
  * SQL uses `?` placeholders and backtick identifiers; MariaDB has no `UPDATE ... RETURNING`, so write then read back by id. Array columns are JSON.
* **Database Client Usage**: 
  * Do **NOT** use `supabase` packages or clients.
  * Use the query builder client `db` imported from `@/app/lib/api-client`.
  * Use the admin client `dbAdmin` imported from `@/app/lib/admin-client`.
* **Asset Loading**: Always wrap dynamic project, profile, and media URLs in `resolveImageUrl` (from `@/app/lib/storage-utils`) to leverage the same-origin asset proxy under `/media-assets/` and avoid CORS issues.
* **Typing**: Enforce strict TypeScript typing. Avoid using `any`; define explicit interfaces in `api-client.ts` or corresponding TS files.
* **Component Styling**: Styled using Vanilla CSS inside dynamic Tailwind CSS frameworks.

## Frontend Architecture (atomic design, conventional folder names)

Layers follow atomic design, but folders use the names the Next.js/React community uses. Never create folders named `atoms`, `molecules`, `organisms` or `templates`.

| Layer | Folder | What goes there |
|---|---|---|
| Atoms & molecules | `src/components/ui/` | shadcn primitives plus small shared building blocks (`Kbd`, `StatusDot`, `Overline`, `TextLink`, `Badge` variants, `DescriptionList`, `SectionTable`, `Field`, `TagFilter`, `UserAvatar`, loading/error/empty states). No data fetching, no domain types. |
| Templates | `src/components/layout/` | `AppShell` (content + bottom command bar), `SiteNav`, `IconLink` / `IconButton` / `BarDivider`, `ThemeMenu`, `PageColumn` / `PageHeader`, `SplitLayout`, clock. |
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
