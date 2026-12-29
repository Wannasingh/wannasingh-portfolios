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
