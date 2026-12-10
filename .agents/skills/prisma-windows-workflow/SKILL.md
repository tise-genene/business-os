---
name: prisma-windows-workflow
description: >-
  Use this skill whenever modifying prisma/schema.prisma, creating PostgreSQL migrations, regenerating Prisma Client, or seeding Ethiopian regulatory data on Windows. Handles non-interactive enum migration diffs, dual dev/test DB deployment, and query_engine-windows.dll.node file locks.
---

# Prisma & Database Migration Workflow (Windows)

## Steps

1. **Never reset or truncate `eagle_pathway_dev`** when user dev data exists.
2. **Create a clean migration** when changing enums or tables in `prisma/schema.prisma`:
   - Prefer `npx prisma migrate dev --name <snake_case_name>`.
   - If `migrate dev` fails in a non-interactive shell on enum modifications, generate the SQL diff with `prisma migrate diff`:
     ```powershell
     npx prisma migrate diff --from-url "postgresql://eagle@localhost:55432/eagle_pathway_dev?schema=public" --to-schema-datamodel prisma/schema.prisma --script --output prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql
     ```
   - Always use Prisma's `--output` flag (never PowerShell `>` redirection, which writes UTF-16LE null bytes that fail `P3018`).
3. **Apply migrations to BOTH databases (`dev` and `test`)**:
   ```powershell
   npx prisma migrate deploy
   $env:DATABASE_URL="postgresql://eagle@localhost:55432/eagle_pathway_test?schema=public"; npx prisma migrate deploy
   ```
4. **Regenerate Prisma Client**:
   ```powershell
   npx prisma generate
   ```
   - If `npx prisma generate` updates `index.js` and `index.d.ts` in `node_modules/.prisma/client` but hits `EPERM` renaming `query_engine-windows.dll.node` because an external `next dev` process holds the DLL lock, copy `prisma/schema.prisma` to `node_modules/.prisma/client/schema.prisma` so client types and schema stay synchronized.
5. **Reseed dev database** if `prisma/seed.ts` changed:
   ```powershell
   npm run db:seed
   ```
