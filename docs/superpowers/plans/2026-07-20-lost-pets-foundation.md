# Lost Pets Platform — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Repo-specific notes (confirmed with the user before writing this plan):** the project's convention
> skills (`.claude/skills/{class-naming,controller,dependency-injection,dto,enum,exception-handler,
> gateway,logging,repository,service,swagger,testing,usecase}`) illustrate every example under
> `apps/api/src/...`, but this repo's actual API app is `apps/server` (Better-T-Stack/Turborepo
> scaffold) — same conventions, real folder. Session authentication is already handled by Clerk
> (`@clerk/fastify`, registered in `apps/server/src/index.ts`); the `identity` module built here owns
> the **local profile** layered on top of that session (CPF hash, username, role, status), it does not
> reimplement login/register/logout.

**Goal:** Stand up the foundation layer of the Lost Pets platform — local identity profiles with
hashed CPF, role-based access (`USER`/`MODERATOR`/`ADMIN`), an append-only audit log, the auth guards
every future module (posts, messaging, moderation) will build on, and a way to provision the first
admin outside the normal app flow — implemented with this project's layered convention (`route →
usecase → service → repository`).

**Architecture:** `apps/server/src/modules/identity/` owns the identity domain (schema, DTO,
repository, service, usecases, routes). `apps/server/src/infra/` holds cross-cutting concerns shared by
every future module: `errors/` + `exception-handler.ts` (global error mapping), `auth.ts` (session and
role guards wrapping Clerk), `db/prisma.ts` (the Prisma singleton exposed through Fastify DI),
`audit/` (the append-only `AuditLog` repository/service), `crypto/` (CPF hashing), `logging.ts`
(request log config). `apps/server/src/shared/enums/` holds `Role`, since more than one future module
(identity, moderation) will check it. Every service/repository is instantiated once in `app.ts` and
injected via `app.decorate`, never `new`'d by a usecase or route. `apps/server/scripts/seed-admin.ts`
provisions the first admin identity directly through the repository, outside any HTTP route. Every
automated test mocks its direct collaborator only (repository mocks `PrismaClient`, service mocks
repository, usecase/route tests mock the service) — nothing in the automated suite touches a real
Postgres; real integration is validated manually against the Docker/QA environment.

**Tech Stack:** Fastify 5, `fastify-type-provider-zod` + `@fastify/swagger` + `@fastify/swagger-ui`
(new), Prisma 7 (`@prisma/adapter-pg`), Postgres, Zod 4, `@clerk/fastify` (existing, kept as the
session provider), Vitest + `vitest-mock-extended` (new — no test runner exists in the repo yet).

## Global Constraints

- Layering is `route → usecase → service → repository`: a route never calls a service/repository
  directly; a service never calls another module's service; only the usecase orchestrates more than
  one collaborator (a module's own service plus a cross-cutting infra service, e.g. `AuditLogService`).
- Every DTO is `z.infer<typeof someSchema>` — never a hand-written `interface`/`type` duplicating a
  shape, even for internal (non-HTTP) shapes like a repository's create input.
- Finite-value fields are enums, values written in full words (`ACTIVE`, not codes). When the value is
  a Prisma column, the enum is declared once in `schema.prisma` and reused everywhere via
  `z.nativeEnum(...)`, imported from a single per-enum wrapper file — never redeclared.
- Every route declares a `response` schema — no exceptions, even for simple routes — since that's what
  strips a sensitive field (e.g. `cpfHash`) from the JSON response automatically.
- Services and repositories are instantiated exactly once, in `app.ts`, and decorated on the root
  Fastify instance before any route plugin is registered. No layer ever calls `new XService()` /
  `new XRepository()` itself.
- `AuditLog` is append-only infra (`infra/audit/`), written by usecases (not services) for every
  sensitive action — never updated, never deleted by application code.
- CPF is never stored in plain text — only an HMAC-SHA256 hash, keyed by a server-only secret
  (`CPF_HASH_SECRET`).
- Uniqueness of `email`, `username`, and `cpfHash` is enforced at the database level (`@unique` in
  Prisma); the repository translates the resulting `P2002` violation into a `ConflictError`, never
  leaking a raw Prisma error.
- No automated test touches a real Postgres connection: repository tests mock `PrismaClient`
  (`vitest-mock-extended`), service tests mock the repository, usecase/route tests build the app via
  `buildApp(env, overrides)` with the module's service(s) mocked.

---

## Task 1: Test tooling

**Files:**
- Create: `apps/server/vitest.config.ts`
- Create: `apps/server/vitest.setup.ts`
- Create: `apps/server/test/test-env.ts`
- Modify: `apps/server/package.json` (add `vitest`, `vitest-mock-extended`, `fastify-type-provider-zod`
  dependencies, `test`/`test:watch` scripts)
- Modify: `packages/env/src/server.ts` (add `CPF_HASH_SECRET`, export `Env` type)
- Modify: `apps/server/.env` (add blank `CPF_HASH_SECRET=` line for local dev)
- Modify: `package.json` (root — add `"test": "turbo run test"`)
- Modify: `turbo.json` (add `test` task)

**Interfaces:**
- Produces: `testEnv: Env` (a fully-populated fake env object) — used by every usecase/route test from
  Task 12 onward. `fastify-type-provider-zod`'s `validatorCompiler`/`hasZodFastifySchemaValidationErrors`
  become available starting Task 2.

- [ ] **Step 1: Add the env var and export the `Env` type**

Edit `packages/env/src/server.ts`, add to the `server` object (after `CLERK_PUBLISHABLE_KEY`):

```ts
CPF_HASH_SECRET: z.string().min(16),
```

Add at the bottom of the file:

```ts
export type Env = typeof env;
```

Edit `apps/server/.env`, add a new line:

```
CPF_HASH_SECRET=
```

- [ ] **Step 2: Add Vitest, vitest-mock-extended, and fastify-type-provider-zod**

Edit `apps/server/package.json`, add to `devDependencies`:

```json
"vitest": "^3.2.4",
"vitest-mock-extended": "^3.1.0"
```

Add to `dependencies`:

```json
"fastify-type-provider-zod": "^7.0.0"
```

Add to `scripts`:

```json
"test": "vitest run",
"test:watch": "vitest"
```

Run: `npm install`
Expected: install completes, `vitest` present in `apps/server/node_modules/.bin`.

- [ ] **Step 3: Add root test script and turbo task**

Edit root `package.json`, add to `scripts` (after `"check-types"`):

```json
"test": "turbo run test",
```

Edit `turbo.json`, add to `tasks` (after `"check-types"`):

```json
"test": {
  "cache": false
},
```

- [ ] **Step 4: Create the Vitest config and setup file**

Create `apps/server/vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    include: ["test/**/*.test.ts"],
  },
});
```

Create `apps/server/vitest.setup.ts`:

```ts
// Populates the env vars the Zod-validated `env` singleton (@Lost-Pets-v2/env/server) requires at
// import time. No automated test connects to a real database — PrismaClient's constructor doesn't
// connect eagerly, and every repository test mocks it — this only satisfies env validation.
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
process.env.CLERK_SECRET_KEY ??= "test_clerk_secret_key";
process.env.CLERK_PUBLISHABLE_KEY ??= "test_clerk_publishable_key";
process.env.CORS_ORIGIN ??= "http://localhost:3001";
process.env.CPF_HASH_SECRET ??= "test-cpf-hash-secret-value";
process.env.NODE_ENV ??= "test";
```

- [ ] **Step 5: Create the shared test env fixture**

Create `apps/server/test/test-env.ts`:

```ts
import type { Env } from "@Lost-Pets-v2/env/server";

export const testEnv: Env = {
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  CLERK_SECRET_KEY: "test_clerk_secret_key",
  CLERK_PUBLISHABLE_KEY: "test_clerk_publishable_key",
  CORS_ORIGIN: "http://localhost:3001",
  NODE_ENV: "test",
  CPF_HASH_SECRET: "test-cpf-hash-secret-value",
};
```

- [ ] **Step 6: Commit**

```bash
git add apps/server/package.json apps/server/vitest.config.ts apps/server/vitest.setup.ts apps/server/test/test-env.ts apps/server/.env packages/env/src/server.ts package.json turbo.json package-lock.json
git commit -m "test: add vitest tooling and shared test env fixture"
```

---

## Task 2: Shared errors + global exception handler

**Files:**
- Create: `apps/server/src/infra/errors/app-error.ts`
- Create: `apps/server/src/infra/errors/index.ts`
- Create: `apps/server/src/infra/exception-handler.ts`
- Test: `apps/server/test/infra/exception-handler.test.ts`

**Interfaces:**
- Produces: `AppError`, `NotFoundError`, `UnauthorizedError`, `ForbiddenError`, `ConflictError` (from
  `infra/errors`) — used by Tasks 8, 9, 10, 11. `formatErrorResponse` (Fastify error handler) — used by
  Task 12 (`app.ts`).

- [ ] **Step 1: Write the failing test**

Create `apps/server/test/infra/exception-handler.test.ts`:

```ts
import Fastify from "fastify";
import { validatorCompiler } from "fastify-type-provider-zod";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ConflictError, NotFoundError } from "../../src/infra/errors";
import { formatErrorResponse } from "../../src/infra/exception-handler";

function buildTestApp() {
  const app = Fastify();
  app.setErrorHandler(formatErrorResponse);
  app.setValidatorCompiler(validatorCompiler);

  app.get("/boom/conflict", async () => {
    throw new ConflictError("email já cadastrado");
  });
  app.get("/boom/not-found", async () => {
    throw new NotFoundError("identidade não encontrada");
  });
  app.post("/boom/validation", { schema: { body: z.object({ name: z.string() }) } }, async () => "ok");
  app.get("/boom/unknown", async () => {
    throw new Error("unexpected");
  });

  return app;
}

describe("formatErrorResponse", () => {
  it("maps ConflictError to 409 with the nested error shape", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/boom/conflict" });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: "CONFLICT", message: "email já cadastrado" } });
  });

  it("maps NotFoundError to 404", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/boom/not-found" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("maps a Fastify/Zod body validation failure to 400", async () => {
    const res = await buildTestApp().inject({ method: "POST", url: "/boom/validation", payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "INVALID_BODY" } });
  });

  it("maps unknown errors to 500 without leaking details", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/boom/unknown" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../src/infra/errors'`.

- [ ] **Step 3: Implement the error classes**

Create `apps/server/src/infra/errors/app-error.ts`:

```ts
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso não encontrado") {
    super(404, "NOT_FOUND", message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Autenticação necessária") {
    super(401, "UNAUTHORIZED", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Acesso não permitido") {
    super(403, "FORBIDDEN", message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflito de dados") {
    super(409, "CONFLICT", message);
  }
}
```

Create `apps/server/src/infra/errors/index.ts`:

```ts
export { AppError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "./app-error";
```

- [ ] **Step 4: Implement the global exception handler**

`fastify-type-provider-zod`'s `validatorCompiler` does **not** throw a raw `ZodError` on a failed body
validation — it returns a Fastify-native validation error (`error.validation`, an array of
`{ keyword, instancePath, schemaPath, message, params }` entries) that Fastify routes through
`setErrorHandler` like any other error. The library exports `hasZodFastifySchemaValidationErrors` as
the documented type guard for that exact shape (see its README, "Customizing error responses") — a
bare `error instanceof ZodError` check would silently miss every real route validation failure and
fall through to 500.

Create `apps/server/src/infra/exception-handler.ts`:

```ts
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

import { AppError } from "./errors";

export function formatErrorResponse(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  if (error instanceof AppError) {
    reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    return;
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    reply.code(400).send({
      error: {
        code: "INVALID_BODY",
        message: error.validation.map((issue) => issue.message ?? "Campo inválido").join(", "),
      },
    });
    return;
  }

  if (error instanceof ZodError) {
    reply.code(400).send({
      error: { code: "INVALID_BODY", message: error.issues.map((issue) => issue.message).join(", ") },
    });
    return;
  }

  request.log.error(error);
  reply.code(500).send({ error: { code: "INTERNAL_ERROR", message: "Erro interno" } });
}
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 4 tests passing.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/infra/errors apps/server/src/infra/exception-handler.ts apps/server/test/infra/exception-handler.test.ts
git commit -m "feat: add shared error classes and global exception handler"
```

---

## Task 3: Prisma schema — Identity and AuditLog

**Files:**
- Create: `packages/db/prisma/schema/identity.prisma`
- Create: `packages/db/prisma/schema/audit-log.prisma`
- Modify: `packages/db/src/index.ts` (re-export generated types)
- Create: `apps/server/src/shared/enums/role.enum.ts`
- Create: `apps/server/src/modules/identity/identity-status.enum.ts`
- Create: `apps/server/src/infra/db/prisma.ts`

**Interfaces:**
- Produces: Prisma models `Identity` and `AuditLog`, enums `Role` (`USER`/`MODERATOR`/`ADMIN`) and
  `IdentityStatus` (`ACTIVE`/`SUSPENDED`/`BANNED`), wrapped as `Role`/`RoleSchema` and
  `IdentityStatus`/`IdentityStatusSchema`, and the `prisma` singleton re-exported from
  `infra/db/prisma.ts`. Used by every later task.

This task has no automated test — per the `testing` convention, no automated test touches a real
database; schema correctness is verified by `db:push`/`db:generate` succeeding, and the resulting
generated types are exercised indirectly by every later task's mocked tests.

- [ ] **Step 1: Add the Prisma models**

Create `packages/db/prisma/schema/identity.prisma`:

```prisma
enum Role {
  USER
  MODERATOR
  ADMIN
}

enum IdentityStatus {
  ACTIVE
  SUSPENDED
  BANNED
}

model Identity {
  id             String         @id @default(uuid())
  externalAuthId String         @unique
  email          String         @unique
  username       String         @unique
  name           String
  cpfHash        String         @unique
  phone          String?
  whatsapp       String?
  role           Role           @default(USER)
  status         IdentityStatus @default(ACTIVE)
  createdAt      DateTime       @default(now())
  updatedAt      DateTime       @updatedAt

  auditLogs AuditLog[]

  @@map("identities")
}
```

Create `packages/db/prisma/schema/audit-log.prisma`:

```prisma
model AuditLog {
  id         String   @id @default(uuid())
  actorId    String
  actor      Identity @relation(fields: [actorId], references: [id])
  action     String
  entityType String
  entityId   String
  metadata   Json?
  createdAt  DateTime @default(now())

  @@index([actorId])
  @@index([entityType, entityId])
  @@map("audit_logs")
}
```

- [ ] **Step 2: Re-export generated types from the db package**

Edit `packages/db/src/index.ts`, add after the `PrismaClient` import:

```ts
export * from "../prisma/generated/client";
```

- [ ] **Step 3: Push the schema and regenerate the client**

Run: `npm run db:start` (starts Postgres if it isn't already running)
Run: `npm run db:push`
Expected: output ends with `Your database is now in sync with your Prisma schema.`

Run: `npm run db:generate`
Expected: output ends with `Generated Prisma Client`.

- [ ] **Step 4: Add the Role enum wrapper**

Create `apps/server/src/shared/enums/role.enum.ts`:

```ts
import { Role } from "@Lost-Pets-v2/db";
import { z } from "zod";

export { Role };
export const RoleSchema = z.nativeEnum(Role);
```

- [ ] **Step 5: Add the IdentityStatus enum wrapper**

Create `apps/server/src/modules/identity/identity-status.enum.ts`:

```ts
import { IdentityStatus } from "@Lost-Pets-v2/db";
import { z } from "zod";

export { IdentityStatus };
export const IdentityStatusSchema = z.nativeEnum(IdentityStatus);
```

- [ ] **Step 6: Add the infra Prisma re-export**

Create `apps/server/src/infra/db/prisma.ts`:

```ts
import prisma from "@Lost-Pets-v2/db";

export { prisma };
```

- [ ] **Step 7: Verify types compile**

Run: `npm run check-types -w apps/server`
Expected: no TypeScript errors (the module has no consumers yet, so this mostly confirms the
Prisma-generated types resolve).

- [ ] **Step 8: Commit**

```bash
git add packages/db/prisma/schema/identity.prisma packages/db/prisma/schema/audit-log.prisma packages/db/src/index.ts apps/server/src/shared/enums/role.enum.ts apps/server/src/modules/identity/identity-status.enum.ts apps/server/src/infra/db/prisma.ts
git commit -m "feat: add Identity and AuditLog Prisma models with enum wrappers"
```

---

## Task 4: CPF utilities

**Files:**
- Create: `apps/server/src/modules/identity/cpf.ts`
- Test: `apps/server/test/modules/identity/cpf.test.ts`
- Create: `apps/server/src/infra/crypto/hash-cpf.ts`
- Test: `apps/server/test/infra/crypto/hash-cpf.test.ts`

**Interfaces:**
- Produces: `normalizeCpf(raw: string): string`, `isValidCpf(raw: string): boolean` — used by Task 7
  (`identity.schema.ts`). `hashCpf(cpf: string, secret: string): string` — used by Task 9
  (`identity.service.ts`) and Task 15 (seed script).

- [ ] **Step 1: Write the failing CPF validation test**

Create `apps/server/test/modules/identity/cpf.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { isValidCpf, normalizeCpf } from "../../../src/modules/identity/cpf";

describe("normalizeCpf", () => {
  it("strips punctuation", () => {
    expect(normalizeCpf("111.444.777-35")).toBe("11144477735");
  });
});

describe("isValidCpf", () => {
  it("accepts a valid CPF with punctuation", () => {
    expect(isValidCpf("111.444.777-35")).toBe(true);
  });

  it("accepts a second valid CPF", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
  });

  it("rejects a CPF with a wrong check digit", () => {
    expect(isValidCpf("123.456.789-00")).toBe(false);
  });

  it("rejects a CPF with all repeated digits", () => {
    expect(isValidCpf("000.000.000-00")).toBe(false);
  });

  it("rejects a CPF with the wrong length", () => {
    expect(isValidCpf("123456789")).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/modules/identity/cpf'`.

- [ ] **Step 3: Implement CPF validation**

Create `apps/server/src/modules/identity/cpf.ts`:

```ts
export function normalizeCpf(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function isValidCpf(raw: string): boolean {
  const cpf = normalizeCpf(raw);
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  const digits = cpf.split("").map(Number);

  // Módulo 11 conforme o algoritmo de cálculo dos dígitos verificadores publicado pela Receita
  // Federal: resto = (soma * 10) % 11; dígito = resto === 10 ? 0 : resto.
  const checkDigit = (base: number[]) => {
    const sum = base.reduce((acc, digit, index) => acc + digit * (base.length + 1 - index), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  const firstCheck = checkDigit(digits.slice(0, 9));
  if (firstCheck !== digits[9]) return false;

  const secondCheck = checkDigit(digits.slice(0, 10));
  return secondCheck === digits[10];
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 6 tests passing.

- [ ] **Step 5: Write the failing CPF hashing test**

Create `apps/server/test/infra/crypto/hash-cpf.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { hashCpf } from "../../../src/infra/crypto/hash-cpf";

describe("hashCpf", () => {
  it("produces the same hash for the same input and secret", () => {
    expect(hashCpf("11144477735", "secret-a")).toBe(hashCpf("11144477735", "secret-a"));
  });

  it("produces different hashes for different input", () => {
    expect(hashCpf("11144477735", "secret-a")).not.toBe(hashCpf("52998224725", "secret-a"));
  });

  it("produces different hashes for different secrets", () => {
    expect(hashCpf("11144477735", "secret-a")).not.toBe(hashCpf("11144477735", "secret-b"));
  });

  it("produces a 64-character hex string", () => {
    expect(hashCpf("11144477735", "secret-a")).toMatch(/^[0-9a-f]{64}$/);
  });
});
```

- [ ] **Step 6: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/infra/crypto/hash-cpf'`.

- [ ] **Step 7: Implement CPF hashing**

Create `apps/server/src/infra/crypto/hash-cpf.ts`:

```ts
import { createHmac } from "node:crypto";

export function hashCpf(cpf: string, secret: string): string {
  return createHmac("sha256", secret).update(cpf).digest("hex");
}
```

- [ ] **Step 8: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 4 new tests passing (14 total).

- [ ] **Step 9: Commit**

```bash
git add apps/server/src/modules/identity/cpf.ts apps/server/test/modules/identity/cpf.test.ts apps/server/src/infra/crypto/hash-cpf.ts apps/server/test/infra/crypto/hash-cpf.test.ts
git commit -m "feat: add CPF validation and hashing utilities"
```

---

## Task 5: AuditLog repository

**Files:**
- Create: `apps/server/src/infra/audit/audit-log.schema.ts`
- Create: `apps/server/src/infra/audit/audit-log.dto.ts`
- Create: `apps/server/src/infra/audit/audit-log.repository.ts`
- Test: `apps/server/test/infra/audit/audit-log.repository.test.ts`

**Interfaces:**
- Produces: `RecordAuditLogDto`, `AuditLogDto` types. `AuditLogRepository` class, constructor
  `(prisma: PrismaClient)`, method `create(dto: RecordAuditLogDto): Promise<AuditLogDto>` — used by
  Task 6 (`audit-log.service.ts`).

- [ ] **Step 1: Define the schema and DTO**

Create `apps/server/src/infra/audit/audit-log.schema.ts`:

```ts
import { z } from "zod";

export const recordAuditLogSchema = z.object({
  actorId: z.string(),
  action: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const auditLogResponseSchema = z.object({
  id: z.string(),
  actorId: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
});
```

Create `apps/server/src/infra/audit/audit-log.dto.ts`:

```ts
import type { z } from "zod";

import type { auditLogResponseSchema, recordAuditLogSchema } from "./audit-log.schema";

export type RecordAuditLogDto = z.infer<typeof recordAuditLogSchema>;
export type AuditLogDto = z.infer<typeof auditLogResponseSchema>;
```

- [ ] **Step 2: Write the failing test**

Create `apps/server/test/infra/audit/audit-log.repository.test.ts`:

```ts
import type { PrismaClient } from "@Lost-Pets-v2/db";
import { describe, expect, it } from "vitest";
import { mockDeep } from "vitest-mock-extended";

import { AuditLogRepository } from "../../../src/infra/audit/audit-log.repository";

describe("AuditLogRepository", () => {
  it("creates an audit log entry via prisma", async () => {
    const prismaMock = mockDeep<PrismaClient>();
    const createdAt = new Date();
    prismaMock.auditLog.create.mockResolvedValue({
      id: "log_1",
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: { username: "ana" },
      createdAt,
    });

    const repository = new AuditLogRepository(prismaMock);
    const result = await repository.create({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: { username: "ana" },
    });

    expect(result.id).toBe("log_1");
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: "identity_1",
        action: "identity.create",
        entityType: "Identity",
        entityId: "identity_1",
        metadata: { username: "ana" },
      },
    });
  });
});
```

- [ ] **Step 3: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/infra/audit/audit-log.repository'`.

- [ ] **Step 4: Implement the repository**

Create `apps/server/src/infra/audit/audit-log.repository.ts`:

```ts
import type { Prisma, PrismaClient } from "@Lost-Pets-v2/db";

import type { AuditLogDto, RecordAuditLogDto } from "./audit-log.dto";

export class AuditLogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(dto: RecordAuditLogDto): Promise<AuditLogDto> {
    const created = await this.prisma.auditLog.create({
      data: {
        actorId: dto.actorId,
        action: dto.action,
        entityType: dto.entityType,
        entityId: dto.entityId,
        metadata: dto.metadata as Prisma.InputJsonValue | undefined,
      },
    });
    return {
      ...created,
      metadata: created.metadata as Record<string, unknown> | null,
    };
  }
}
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 1 new test passing (15 total).

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/infra/audit/audit-log.schema.ts apps/server/src/infra/audit/audit-log.dto.ts apps/server/src/infra/audit/audit-log.repository.ts apps/server/test/infra/audit/audit-log.repository.test.ts
git commit -m "feat: add AuditLogRepository"
```

---

## Task 6: AuditLog service

**Files:**
- Create: `apps/server/src/infra/audit/audit-log.service.ts`
- Test: `apps/server/test/infra/audit/audit-log.service.test.ts`

**Interfaces:**
- Consumes: `AuditLogRepository` (Task 5).
- Produces: `AuditLogService` class, constructor `(repository: AuditLogRepository)`, method
  `record(dto: RecordAuditLogDto): Promise<AuditLogDto>` — used by Task 11 (usecases) and Task 12
  (`app.ts`).

- [ ] **Step 1: Write the failing test**

Create `apps/server/test/infra/audit/audit-log.service.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { mock } from "vitest-mock-extended";

import type { AuditLogRepository } from "../../../src/infra/audit/audit-log.repository";
import { AuditLogService } from "../../../src/infra/audit/audit-log.service";

describe("AuditLogService", () => {
  it("delegates recording to the repository", async () => {
    const repositoryMock = mock<AuditLogRepository>();
    const createdAt = new Date();
    repositoryMock.create.mockResolvedValue({
      id: "log_1",
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: null,
      createdAt,
    });

    const service = new AuditLogService(repositoryMock);
    const result = await service.record({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
    });

    expect(result.id).toBe("log_1");
    expect(repositoryMock.create).toHaveBeenCalledWith({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
    });
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/infra/audit/audit-log.service'`.

- [ ] **Step 3: Implement the service**

Create `apps/server/src/infra/audit/audit-log.service.ts`:

```ts
import type { AuditLogRepository } from "./audit-log.repository";
import type { AuditLogDto, RecordAuditLogDto } from "./audit-log.dto";

export class AuditLogService {
  constructor(private readonly repository: AuditLogRepository) {}

  async record(dto: RecordAuditLogDto): Promise<AuditLogDto> {
    return this.repository.create(dto);
  }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 1 new test passing (16 total).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/infra/audit/audit-log.service.ts apps/server/test/infra/audit/audit-log.service.test.ts
git commit -m "feat: add AuditLogService"
```

---

## Task 7: Identity schema + DTO

**Files:**
- Create: `apps/server/src/modules/identity/identity.schema.ts`
- Create: `apps/server/src/modules/identity/identity.dto.ts`
- Test: `apps/server/test/modules/identity/identity.schema.test.ts`

**Interfaces:**
- Consumes: `isValidCpf`, `normalizeCpf` (Task 4), `RoleSchema` (Task 3), `IdentityStatusSchema` (Task 3).
- Produces: `completeOnboardingBodySchema`, `createIdentitySchema`, `identityResponseSchema`;
  `CompleteOnboardingDto`, `CreateIdentityDto`, `IdentityDto` types — used by Tasks 8, 9, 10, 11, 13, 15.

- [ ] **Step 1: Write the failing test**

Create `apps/server/test/modules/identity/identity.schema.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { completeOnboardingBodySchema, identityResponseSchema } from "../../../src/modules/identity/identity.schema";

describe("completeOnboardingBodySchema", () => {
  it("accepts a valid payload and normalizes the CPF", () => {
    const result = completeOnboardingBodySchema.parse({
      email: "ana@example.com",
      username: "ana",
      cpf: "111.444.777-35",
      name: "Ana",
    });

    expect(result.cpf).toBe("11144477735");
  });

  it("rejects an invalid CPF", () => {
    expect(() =>
      completeOnboardingBodySchema.parse({
        email: "ana@example.com",
        username: "ana",
        cpf: "123.456.789-00",
        name: "Ana",
      }),
    ).toThrow();
  });
});

describe("identityResponseSchema", () => {
  it("strips fields not declared in the schema, like cpfHash", () => {
    const parsed = identityResponseSchema.parse({
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: "USER",
      status: "ACTIVE",
      createdAt: new Date(),
      cpfHash: "should-not-survive",
      externalAuthId: "should-not-survive",
    });

    expect(parsed).not.toHaveProperty("cpfHash");
    expect(parsed).not.toHaveProperty("externalAuthId");
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/modules/identity/identity.schema'`.

- [ ] **Step 3: Implement the schemas**

This repo already uses Zod 4's top-level string-format validators (see `CORS_ORIGIN: z.url()` in
`packages/env/src/server.ts`) rather than the older `.string().url()` chain — follow that same
convention here with `z.email()`.

Create `apps/server/src/modules/identity/identity.schema.ts`:

```ts
import { z } from "zod";

import { RoleSchema } from "../../shared/enums/role.enum";
import { isValidCpf, normalizeCpf } from "./cpf";
import { IdentityStatusSchema } from "./identity-status.enum";

export const completeOnboardingBodySchema = z.object({
  email: z.email().describe("E-mail único do usuário"),
  username: z.string().min(3).max(32).describe("Nome de usuário único"),
  cpf: z
    .string()
    .min(11)
    .refine((value) => isValidCpf(value), { message: "CPF inválido" })
    .transform((value) => normalizeCpf(value))
    .describe("CPF do usuário (com ou sem formatação)"),
  name: z.string().min(1).describe("Nome completo"),
});

export const createIdentitySchema = z.object({
  externalAuthId: z.string(),
  email: z.email(),
  username: z.string().min(3).max(32),
  name: z.string().min(1),
  cpfHash: z.string(),
});

export const identityResponseSchema = z.object({
  id: z.string(),
  email: z.string(),
  username: z.string(),
  name: z.string(),
  role: RoleSchema,
  status: IdentityStatusSchema,
  createdAt: z.date(),
});
```

- [ ] **Step 4: Implement the DTOs**

Create `apps/server/src/modules/identity/identity.dto.ts`:

```ts
import type { z } from "zod";

import type { completeOnboardingBodySchema, createIdentitySchema, identityResponseSchema } from "./identity.schema";

export type CompleteOnboardingDto = z.infer<typeof completeOnboardingBodySchema>;
export type CreateIdentityDto = z.infer<typeof createIdentitySchema>;
export type IdentityDto = z.infer<typeof identityResponseSchema>;
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 3 new tests passing (19 total).

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/modules/identity/identity.schema.ts apps/server/src/modules/identity/identity.dto.ts apps/server/test/modules/identity/identity.schema.test.ts
git commit -m "feat: add identity schema and DTOs"
```

---

## Task 8: Identity repository

**Files:**
- Create: `apps/server/src/modules/identity/identity.repository.ts`
- Test: `apps/server/test/modules/identity/identity.repository.test.ts`

**Interfaces:**
- Consumes: `CreateIdentityDto`, `IdentityDto` (Task 7), `ConflictError` (Task 2), `Role` (Task 3),
  `IdentityStatus` (Task 3).
- Produces: `IdentityRepository` class, constructor `(prisma: PrismaClient)`, methods
  `findByExternalAuthId(externalAuthId: string): Promise<IdentityDto | null>`,
  `create(dto: CreateIdentityDto): Promise<IdentityDto>`,
  `upsertAdmin(dto: CreateIdentityDto): Promise<IdentityDto>` — `create`/`findByExternalAuthId` used by
  Task 9 (`identity.service.ts`); `upsertAdmin` used by Task 15 (seed script).

- [ ] **Step 1: Write the failing test**

Create `apps/server/test/modules/identity/identity.repository.test.ts`:

```ts
import type { PrismaClient } from "@Lost-Pets-v2/db";
import { describe, expect, it } from "vitest";
import { mockDeep } from "vitest-mock-extended";

import { ConflictError } from "../../../src/infra/errors";
import { IdentityRepository } from "../../../src/modules/identity/identity.repository";

describe("IdentityRepository", () => {
  it("creates an identity via prisma", async () => {
    const prismaMock = mockDeep<PrismaClient>();
    const createdAt = new Date();
    prismaMock.identity.create.mockResolvedValue({
      id: "identity_1",
      externalAuthId: "ext_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      cpfHash: "hash",
      phone: null,
      whatsapp: null,
      role: "USER",
      status: "ACTIVE",
      createdAt,
      updatedAt: createdAt,
    } as never);

    const repository = new IdentityRepository(prismaMock);
    const result = await repository.create({
      externalAuthId: "ext_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      cpfHash: "hash",
    });

    expect(result.id).toBe("identity_1");
    expect(prismaMock.identity.create).toHaveBeenCalledWith({
      data: {
        externalAuthId: "ext_1",
        email: "ana@example.com",
        username: "ana",
        name: "Ana",
        cpfHash: "hash",
      },
    });
  });

  it("translates a unique constraint violation into ConflictError on create", async () => {
    const prismaMock = mockDeep<PrismaClient>();
    prismaMock.identity.create.mockRejectedValue({ code: "P2002", meta: { target: ["email"] } });

    const repository = new IdentityRepository(prismaMock);

    await expect(
      repository.create({
        externalAuthId: "ext_2",
        email: "dup@example.com",
        username: "dup",
        name: "Dup",
        cpfHash: "hash2",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("returns null when no identity matches the external auth id", async () => {
    const prismaMock = mockDeep<PrismaClient>();
    prismaMock.identity.findUnique.mockResolvedValue(null);

    const repository = new IdentityRepository(prismaMock);
    const result = await repository.findByExternalAuthId("ext_missing");

    expect(result).toBeNull();
  });

  it("upserts an identity with ADMIN role, creating it if missing", async () => {
    const prismaMock = mockDeep<PrismaClient>();
    const createdAt = new Date();
    prismaMock.identity.upsert.mockResolvedValue({
      id: "identity_admin",
      externalAuthId: "ext_admin",
      email: "admin@example.com",
      username: "admin",
      name: "Admin",
      cpfHash: "hash",
      phone: null,
      whatsapp: null,
      role: "ADMIN",
      status: "ACTIVE",
      createdAt,
      updatedAt: createdAt,
    } as never);

    const repository = new IdentityRepository(prismaMock);
    const result = await repository.upsertAdmin({
      externalAuthId: "ext_admin",
      email: "admin@example.com",
      username: "admin",
      name: "Admin",
      cpfHash: "hash",
    });

    expect(result.role).toBe("ADMIN");
    expect(prismaMock.identity.upsert).toHaveBeenCalledWith({
      where: { externalAuthId: "ext_admin" },
      create: {
        externalAuthId: "ext_admin",
        email: "admin@example.com",
        username: "admin",
        name: "Admin",
        cpfHash: "hash",
        role: "ADMIN",
        status: "ACTIVE",
      },
      update: {
        role: "ADMIN",
        status: "ACTIVE",
      },
    });
  });

  it("translates a unique constraint violation into ConflictError on upsertAdmin", async () => {
    const prismaMock = mockDeep<PrismaClient>();
    prismaMock.identity.upsert.mockRejectedValue({ code: "P2002", meta: { target: ["username"] } });

    const repository = new IdentityRepository(prismaMock);

    await expect(
      repository.upsertAdmin({
        externalAuthId: "ext_admin_2",
        email: "admin2@example.com",
        username: "dupadmin",
        name: "Dup Admin",
        cpfHash: "hash3",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/modules/identity/identity.repository'`.

- [ ] **Step 3: Implement the repository**

Create `apps/server/src/modules/identity/identity.repository.ts`:

```ts
import type { PrismaClient } from "@Lost-Pets-v2/db";

import { ConflictError } from "../../infra/errors";
import { Role } from "../../shared/enums/role.enum";
import type { CreateIdentityDto, IdentityDto } from "./identity.dto";
import { IdentityStatus } from "./identity-status.enum";

function isUniqueConstraintViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";
}

export class IdentityRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByExternalAuthId(externalAuthId: string): Promise<IdentityDto | null> {
    return this.prisma.identity.findUnique({ where: { externalAuthId } });
  }

  async create(dto: CreateIdentityDto): Promise<IdentityDto> {
    try {
      return await this.prisma.identity.create({
        data: {
          externalAuthId: dto.externalAuthId,
          email: dto.email,
          username: dto.username,
          name: dto.name,
          cpfHash: dto.cpfHash,
        },
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new ConflictError("E-mail, username ou CPF já cadastrado");
      }
      throw error;
    }
  }

  // Used only by the admin-provisioning script (Task 15) — outside the normal app flow, so it bypasses
  // the default USER role and is idempotent (safe to re-run against an identity that already exists).
  async upsertAdmin(dto: CreateIdentityDto): Promise<IdentityDto> {
    try {
      return await this.prisma.identity.upsert({
        where: { externalAuthId: dto.externalAuthId },
        create: {
          externalAuthId: dto.externalAuthId,
          email: dto.email,
          username: dto.username,
          name: dto.name,
          cpfHash: dto.cpfHash,
          role: Role.ADMIN,
          status: IdentityStatus.ACTIVE,
        },
        update: {
          role: Role.ADMIN,
          status: IdentityStatus.ACTIVE,
        },
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new ConflictError("E-mail, username ou CPF já cadastrado por outra identidade");
      }
      throw error;
    }
  }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 5 new tests passing (24 total).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/identity/identity.repository.ts apps/server/test/modules/identity/identity.repository.test.ts
git commit -m "feat: add IdentityRepository with unique-constraint translation and admin upsert"
```

---

## Task 9: Identity service

**Files:**
- Create: `apps/server/src/modules/identity/identity.service.ts`
- Test: `apps/server/test/modules/identity/identity.service.test.ts`

**Interfaces:**
- Consumes: `IdentityRepository` (Task 8), `hashCpf` (Task 4), `CompleteOnboardingDto`, `IdentityDto` (Task 7).
- Produces: `IdentityService` class, constructor `(repository: IdentityRepository, cpfHashSecret: string)`,
  methods `completeOnboarding(input: CompleteOnboardingDto & { externalAuthId: string }): Promise<IdentityDto>`,
  `getByExternalAuthId(externalAuthId: string): Promise<IdentityDto | null>` — used by Task 10
  (`infra/auth.ts`), Task 11 (usecases), Task 12 (`app.ts`).

- [ ] **Step 1: Write the failing test**

Create `apps/server/test/modules/identity/identity.service.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { mock } from "vitest-mock-extended";

import type { IdentityRepository } from "../../../src/modules/identity/identity.repository";
import { IdentityService } from "../../../src/modules/identity/identity.service";

describe("IdentityService", () => {
  it("hashes the CPF and delegates creation to the repository", async () => {
    const repositoryMock = mock<IdentityRepository>();
    const createdAt = new Date();
    repositoryMock.create.mockResolvedValue({
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: "USER",
      status: "ACTIVE",
      createdAt,
    } as never);

    const service = new IdentityService(repositoryMock, "test-secret");
    const result = await service.completeOnboarding({
      externalAuthId: "ext_1",
      email: "ana@example.com",
      username: "ana",
      cpf: "11144477735",
      name: "Ana",
    });

    expect(result.id).toBe("identity_1");
    expect(repositoryMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        externalAuthId: "ext_1",
        email: "ana@example.com",
        username: "ana",
        name: "Ana",
      }),
    );
    // Destructuring mock.calls[0][0] directly doesn't compile under this repo's
    // noUncheckedIndexedAccess (tsc treats the indexed access as possibly undefined).
    const createArg = repositoryMock.create.mock.calls[0]?.[0];
    expect(createArg).toBeDefined();
    expect(createArg?.cpfHash).not.toBe("11144477735");
    expect(createArg?.cpfHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("delegates lookup by external auth id to the repository", async () => {
    const repositoryMock = mock<IdentityRepository>();
    repositoryMock.findByExternalAuthId.mockResolvedValue(null);

    const service = new IdentityService(repositoryMock, "test-secret");
    const result = await service.getByExternalAuthId("ext_missing");

    expect(result).toBeNull();
    expect(repositoryMock.findByExternalAuthId).toHaveBeenCalledWith("ext_missing");
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/modules/identity/identity.service'`.

- [ ] **Step 3: Implement the service**

Create `apps/server/src/modules/identity/identity.service.ts`:

```ts
import { hashCpf } from "../../infra/crypto/hash-cpf";
import type { CompleteOnboardingDto, IdentityDto } from "./identity.dto";
import type { IdentityRepository } from "./identity.repository";

export class IdentityService {
  constructor(
    private readonly repository: IdentityRepository,
    private readonly cpfHashSecret: string,
  ) {}

  async completeOnboarding(input: CompleteOnboardingDto & { externalAuthId: string }): Promise<IdentityDto> {
    const cpfHash = hashCpf(input.cpf, this.cpfHashSecret);
    return this.repository.create({
      externalAuthId: input.externalAuthId,
      email: input.email,
      username: input.username,
      name: input.name,
      cpfHash,
    });
  }

  async getByExternalAuthId(externalAuthId: string): Promise<IdentityDto | null> {
    return this.repository.findByExternalAuthId(externalAuthId);
  }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 2 new tests passing (26 total).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/identity/identity.service.ts apps/server/test/modules/identity/identity.service.test.ts
git commit -m "feat: add IdentityService"
```

---

## Task 10: Auth guards

**Files:**
- Create: `apps/server/src/infra/auth.ts`
- Test: `apps/server/test/infra/auth.test.ts`

**Interfaces:**
- Consumes: `UnauthorizedError`, `ForbiddenError` (Task 2), `Role` (Task 3), `IdentityDto` (Task 7),
  `IdentityService` (Task 9, type-only — read dynamically via `request.server.identityService`).
- Produces: `requireAuth`, `requireIdentity` (Fastify preHandlers), `requireRole(...roles: Role[])`
  (preHandler factory); `FastifyRequest.externalAuthId?: string`, `FastifyRequest.currentIdentity?:
  IdentityDto` type augmentation — used by Task 13 (`identity.routes.ts`).

- [ ] **Step 1: Write the failing test**

Create `apps/server/test/infra/auth.test.ts`:

```ts
vi.mock("@clerk/fastify", () => ({
  getAuth: vi.fn(),
}));

import { getAuth } from "@clerk/fastify";
import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { mock } from "vitest-mock-extended";

import { requireAuth, requireIdentity, requireRole } from "../../src/infra/auth";
import { ForbiddenError, UnauthorizedError } from "../../src/infra/errors";
import type { IdentityService } from "../../src/modules/identity/identity.service";
import { Role } from "../../src/shared/enums/role.enum";

function buildRequest(identityService: IdentityService): FastifyRequest {
  return { server: { identityService } } as unknown as FastifyRequest;
}

describe("requireAuth", () => {
  it("sets externalAuthId when a session exists", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_1" } as never);
    const request = {} as FastifyRequest;

    await requireAuth(request, {} as FastifyReply);

    expect(request.externalAuthId).toBe("ext_1");
  });

  it("throws UnauthorizedError when there is no session", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: null } as never);
    const request = {} as FastifyRequest;

    await expect(requireAuth(request, {} as FastifyReply)).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

describe("requireIdentity", () => {
  it("attaches the local identity when it exists and is active", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_2" } as never);
    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.getByExternalAuthId.mockResolvedValue({
      id: "identity_2",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: Role.USER,
      status: "ACTIVE",
      createdAt: new Date(),
    } as never);

    const request = buildRequest(identityServiceMock);
    await requireIdentity(request, {} as FastifyReply);

    expect(request.currentIdentity?.id).toBe("identity_2");
  });

  it("rejects when there is no local identity yet", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_3" } as never);
    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.getByExternalAuthId.mockResolvedValue(null);

    const request = buildRequest(identityServiceMock);

    await expect(requireIdentity(request, {} as FastifyReply)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when the account is banned", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_4" } as never);
    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.getByExternalAuthId.mockResolvedValue({
      id: "identity_4",
      email: "banned@example.com",
      username: "banned",
      name: "Banned",
      role: Role.USER,
      status: "BANNED",
      createdAt: new Date(),
    } as never);

    const request = buildRequest(identityServiceMock);

    await expect(requireIdentity(request, {} as FastifyReply)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("requireRole", () => {
  it("allows a matching role", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_5" } as never);
    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.getByExternalAuthId.mockResolvedValue({
      id: "identity_5",
      email: "mod@example.com",
      username: "mod",
      name: "Mod",
      role: Role.MODERATOR,
      status: "ACTIVE",
      createdAt: new Date(),
    } as never);

    const request = buildRequest(identityServiceMock);

    await expect(requireRole(Role.MODERATOR, Role.ADMIN)(request, {} as FastifyReply)).resolves.not.toThrow();
  });

  it("rejects a non-matching role", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_6" } as never);
    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.getByExternalAuthId.mockResolvedValue({
      id: "identity_6",
      email: "user@example.com",
      username: "user",
      name: "User",
      role: Role.USER,
      status: "ACTIVE",
      createdAt: new Date(),
    } as never);

    const request = buildRequest(identityServiceMock);

    await expect(requireRole(Role.MODERATOR, Role.ADMIN)(request, {} as FastifyReply)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../src/infra/auth'`.

- [ ] **Step 3: Implement the guards**

Create `apps/server/src/infra/auth.ts`:

```ts
import { getAuth } from "@clerk/fastify";
import type { FastifyReply, FastifyRequest } from "fastify";

import type { IdentityDto } from "../modules/identity/identity.dto";
import { Role } from "../shared/enums/role.enum";
import { ForbiddenError, UnauthorizedError } from "./errors";

declare module "fastify" {
  interface FastifyRequest {
    externalAuthId?: string;
    currentIdentity?: IdentityDto;
  }
}

export async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const { userId } = getAuth(request);
  if (!userId) {
    throw new UnauthorizedError();
  }
  request.externalAuthId = userId;
}

export async function requireIdentity(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireAuth(request, reply);

  const identity = await request.server.identityService.getByExternalAuthId(request.externalAuthId as string);
  if (!identity) {
    throw new ForbiddenError("Cadastro incompleto");
  }
  if (identity.status !== "ACTIVE") {
    throw new ForbiddenError("Conta suspensa ou banida");
  }
  request.currentIdentity = identity;
}

export function requireRole(...roles: Role[]) {
  return async function requireRoleHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    await requireIdentity(request, reply);

    if (!roles.includes(request.currentIdentity?.role as Role)) {
      throw new ForbiddenError("Permissão insuficiente para esta ação");
    }
  };
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 7 new tests passing (33 total).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/infra/auth.ts apps/server/test/infra/auth.test.ts
git commit -m "feat: add requireAuth/requireIdentity/requireRole guards"
```

---

## Task 11: Identity usecases

**Files:**
- Create: `apps/server/src/modules/identity/complete-onboarding.usecase.ts`
- Create: `apps/server/src/modules/identity/get-current-identity.usecase.ts`
- Test: `apps/server/test/modules/identity/complete-onboarding.usecase.test.ts`
- Test: `apps/server/test/modules/identity/get-current-identity.usecase.test.ts`

**Interfaces:**
- Consumes: `IdentityService` (Task 9), `AuditLogService` (Task 6), `CompleteOnboardingDto`,
  `IdentityDto` (Task 7).
- Produces: `completeOnboardingUsecase(input, deps): Promise<IdentityDto>`,
  `getCurrentIdentityUsecase(identity: IdentityDto): IdentityDto` — used by Task 13
  (`identity.routes.ts`).

- [ ] **Step 1: Write the failing test for onboarding**

Create `apps/server/test/modules/identity/complete-onboarding.usecase.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { mock } from "vitest-mock-extended";

import type { AuditLogService } from "../../../src/infra/audit/audit-log.service";
import { completeOnboardingUsecase } from "../../../src/modules/identity/complete-onboarding.usecase";
import type { IdentityService } from "../../../src/modules/identity/identity.service";

describe("completeOnboardingUsecase", () => {
  it("completes onboarding and records an audit log entry for the created identity", async () => {
    const identityServiceMock = mock<IdentityService>();
    const createdAt = new Date();
    identityServiceMock.completeOnboarding.mockResolvedValue({
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: "USER",
      status: "ACTIVE",
      createdAt,
    } as never);
    const auditLogServiceMock = mock<AuditLogService>();

    const result = await completeOnboardingUsecase(
      { externalAuthId: "ext_1", email: "ana@example.com", username: "ana", cpf: "11144477735", name: "Ana" },
      { identityService: identityServiceMock, auditLogService: auditLogServiceMock },
    );

    expect(result.id).toBe("identity_1");
    expect(auditLogServiceMock.record).toHaveBeenCalledWith({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: { username: "ana" },
    });
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/modules/identity/complete-onboarding.usecase'`.

- [ ] **Step 3: Implement the onboarding usecase**

Create `apps/server/src/modules/identity/complete-onboarding.usecase.ts`:

```ts
import type { AuditLogService } from "../../infra/audit/audit-log.service";
import type { CompleteOnboardingDto, IdentityDto } from "./identity.dto";
import type { IdentityService } from "./identity.service";

export interface CompleteOnboardingUsecaseDeps {
  identityService: IdentityService;
  auditLogService: AuditLogService;
}

export async function completeOnboardingUsecase(
  input: CompleteOnboardingDto & { externalAuthId: string },
  deps: CompleteOnboardingUsecaseDeps,
): Promise<IdentityDto> {
  const identity = await deps.identityService.completeOnboarding(input);

  await deps.auditLogService.record({
    actorId: identity.id,
    action: "identity.create",
    entityType: "Identity",
    entityId: identity.id,
    metadata: { username: identity.username },
  });

  return identity;
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 1 new test passing (34 total).

- [ ] **Step 5: Write the failing test for get-current-identity**

Create `apps/server/test/modules/identity/get-current-identity.usecase.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { getCurrentIdentityUsecase } from "../../../src/modules/identity/get-current-identity.usecase";
import type { IdentityDto } from "../../../src/modules/identity/identity.dto";

describe("getCurrentIdentityUsecase", () => {
  it("returns the identity already resolved by the auth guard", () => {
    const identity: IdentityDto = {
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: "USER",
      status: "ACTIVE",
      createdAt: new Date(),
    } as never;

    expect(getCurrentIdentityUsecase(identity)).toBe(identity);
  });
});
```

- [ ] **Step 6: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../../../src/modules/identity/get-current-identity.usecase'`.

- [ ] **Step 7: Implement the get-current-identity usecase**

Create `apps/server/src/modules/identity/get-current-identity.usecase.ts`:

```ts
import type { IdentityDto } from "./identity.dto";

// Trivial by design: requireIdentity (infra/auth.ts) already resolved and validated the identity
// before the route handler runs. This usecase exists to keep every route going through the
// route → usecase → service layering, not to re-fetch what the guard already loaded.
export function getCurrentIdentityUsecase(identity: IdentityDto): IdentityDto {
  return identity;
}
```

- [ ] **Step 8: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 1 new test passing (35 total).

- [ ] **Step 9: Commit**

```bash
git add apps/server/src/modules/identity/complete-onboarding.usecase.ts apps/server/src/modules/identity/get-current-identity.usecase.ts apps/server/test/modules/identity/complete-onboarding.usecase.test.ts apps/server/test/modules/identity/get-current-identity.usecase.test.ts
git commit -m "feat: add identity usecases"
```

---

## Task 12: App skeleton (DI wiring, logging, swagger)

**Files:**
- Create: `apps/server/src/infra/logging.ts`
- Create: `apps/server/src/app.ts`
- Modify: `apps/server/package.json` (add `@fastify/swagger`, `@fastify/swagger-ui`)
- Test: `apps/server/test/app.test.ts`

**Interfaces:**
- Consumes: `formatErrorResponse` (Task 2), `IdentityRepository`/`IdentityService` (Tasks 8–9),
  `AuditLogRepository`/`AuditLogService` (Tasks 5–6), `prisma` (Task 3).
- Produces: `buildApp(env: Env, overrides?: BuildAppOverrides): FastifyInstance` — used by Task 13
  (route tests) and Task 14 (`index.ts`). No identity routes are registered yet — that's Task 13.

- [ ] **Step 1: Add the new dependencies**

Edit `apps/server/package.json`, add to `dependencies`:

```json
"@fastify/swagger": "^9.8.1",
"@fastify/swagger-ui": "^6.1.0"
```

Run: `npm install`

- [ ] **Step 2: Implement the logging config**

Create `apps/server/src/infra/logging.ts`:

```ts
import { randomUUID } from "node:crypto";

import type { Env } from "@Lost-Pets-v2/env/server";
import type { FastifyServerOptions } from "fastify";

const requestLogSerializers = {
  req(request: { method: string; url: string }) {
    return { method: request.method, url: request.url };
  },
  res(reply: { statusCode: number }) {
    return { statusCode: reply.statusCode };
  },
};

export function buildLoggerOptions(env: Env): FastifyServerOptions["logger"] {
  return {
    level: env.NODE_ENV === "test" ? "silent" : "info",
    serializers: requestLogSerializers,
  };
}

export function genRequestId(req: { headers: Record<string, string | string[] | undefined> }): string {
  const existing = req.headers["x-request-id"];
  const headerValue = Array.isArray(existing) ? existing[0] : existing;
  return headerValue && headerValue.length > 0 ? headerValue : randomUUID();
}
```

- [ ] **Step 3: Write the failing test**

Create `apps/server/test/app.test.ts`:

```ts
vi.mock("@clerk/fastify", () => ({
  clerkPlugin: async () => {},
  getAuth: vi.fn(),
}));

import { describe, expect, it, vi } from "vitest";
import { mock } from "vitest-mock-extended";

import { buildApp } from "../src/app";
import type { AuditLogService } from "../src/infra/audit/audit-log.service";
import type { IdentityService } from "../src/modules/identity/identity.service";
import { testEnv } from "./test-env";

describe("buildApp", () => {
  it("responds OK on the root route", async () => {
    const app = buildApp(testEnv);
    const res = await app.inject({ method: "GET", url: "/" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("OK");
  });

  it("decorates identityService and auditLogService with the provided overrides", async () => {
    const identityServiceMock = mock<IdentityService>();
    const auditLogServiceMock = mock<AuditLogService>();

    const app = buildApp(testEnv, { identityService: identityServiceMock, auditLogService: auditLogServiceMock });

    expect(app.identityService).toBe(identityServiceMock);
    expect(app.auditLogService).toBe(auditLogServiceMock);
  });

  it("exposes swagger docs outside production", async () => {
    const app = buildApp(testEnv);
    const res = await app.inject({ method: "GET", url: "/docs/json" });
    expect(res.statusCode).toBe(200);
  });
});
```

- [ ] **Step 4: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../src/app'`.

- [ ] **Step 5: Implement the app skeleton**

Create `apps/server/src/app.ts`:

```ts
import { clerkPlugin } from "@clerk/fastify";
import fastifyCors from "@fastify/cors";
import fastifySwagger from "@fastify/swagger";
import fastifySwaggerUi from "@fastify/swagger-ui";
import type { Env } from "@Lost-Pets-v2/env/server";
import Fastify from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

import { AuditLogRepository } from "./infra/audit/audit-log.repository";
import { AuditLogService } from "./infra/audit/audit-log.service";
import { prisma } from "./infra/db/prisma";
import { formatErrorResponse } from "./infra/exception-handler";
import { buildLoggerOptions, genRequestId } from "./infra/logging";
import { IdentityRepository } from "./modules/identity/identity.repository";
import { IdentityService } from "./modules/identity/identity.service";

declare module "fastify" {
  interface FastifyInstance {
    prisma: typeof prisma;
    identityRepository: IdentityRepository;
    identityService: IdentityService;
    auditLogRepository: AuditLogRepository;
    auditLogService: AuditLogService;
  }
}

export interface BuildAppOverrides {
  identityService?: IdentityService;
  auditLogService?: AuditLogService;
}

export function buildApp(env: Env, overrides: BuildAppOverrides = {}) {
  const app = Fastify({
    logger: buildLoggerOptions(env),
    genReqId: genRequestId,
  });

  app.setErrorHandler(formatErrorResponse);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate("prisma", prisma);
  app.addHook("onClose", async (instance) => {
    await instance.prisma.$disconnect();
  });

  const identityRepository = new IdentityRepository(prisma);
  app.decorate("identityRepository", identityRepository);
  app.decorate("identityService", overrides.identityService ?? new IdentityService(identityRepository, env.CPF_HASH_SECRET));

  const auditLogRepository = new AuditLogRepository(prisma);
  app.decorate("auditLogRepository", auditLogRepository);
  app.decorate("auditLogService", overrides.auditLogService ?? new AuditLogService(auditLogRepository));

  app.register(fastifyCors, {
    origin: env.CORS_ORIGIN,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    credentials: true,
    maxAge: 86400,
  });

  app.register(clerkPlugin, {
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    secretKey: env.CLERK_SECRET_KEY,
  });

  if (env.NODE_ENV !== "production") {
    app.register(fastifySwagger, {
      transform: jsonSchemaTransform,
      openapi: { info: { title: "Lost Pets API", version: "1.0.0" } },
    });
    app.register(fastifySwaggerUi, { routePrefix: "/docs" });
  }

  app.get("/", async () => "OK");

  return app;
}
```

- [ ] **Step 5b: Fix a silent mock/decorate interaction before running the test**

Running the test at this point fails the override-decoration assertion (`app.identityService` reads back as `undefined` even though `overrides.identityService` was provided) — not because `app.ts` is wrong, but because of an interaction between Fastify and `vitest-mock-extended`: Fastify's `decorate(name, value)` (`node_modules/fastify/lib/decorate.js`) special-cases any value whose `.getter`/`.setter` properties are functions, treating it as an accessor descriptor instead of storing it directly. `vitest-mock-extended`'s `mock<T>()` returns a `Proxy` that auto-vivifies a `vi.fn()` for *any* accessed property name — including `getter`/`setter` — so `app.decorate("identityService", mock<IdentityService>())` silently installs a broken accessor instead of the mock.

Add to `apps/server/vitest.setup.ts` (append at the end):

```ts
// vitest-mock-extended's mock() proxy auto-vivifies a function for ANY accessed property name,
// including "getter"/"setter". Fastify's app.decorate(name, value) special-cases any value whose
// .getter/.setter are functions, treating it as an accessor descriptor instead of a plain value —
// so decorating with a raw mock (e.g. app.decorate("identityService", mock<IdentityService>()))
// silently reads back as undefined. Widen the library's default ignore-list (which already excludes
// "then" to avoid mocks being mistaken for thenables) to also exclude "getter"/"setter".
import { VitestMockExtended } from "vitest-mock-extended";

VitestMockExtended.configure({ ignoreProps: ["then", "getter", "setter"] });
```

This is test-infra-only, applies globally (every later task that decorates a mocked service via `buildApp(env, overrides)` — Task 13 onward — depends on this), and doesn't change `app.ts`/`app.test.ts` from the code above.

- [ ] **Step 6: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 3 new tests passing (38 total).

- [ ] **Step 7: Commit**

```bash
git add apps/server/package.json apps/server/src/infra/logging.ts apps/server/src/app.ts apps/server/test/app.test.ts apps/server/vitest.setup.ts
git commit -m "feat: add app skeleton with DI wiring, logging config, and swagger docs"
```

---

## Task 13: Identity routes

**Files:**
- Create: `apps/server/src/modules/identity/identity.routes.ts`
- Modify: `apps/server/src/app.ts` (register `identityPlugin`)
- Test: `apps/server/test/modules/identity/identity.routes.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `requireIdentity` (Task 10), `completeOnboardingUsecase`,
  `getCurrentIdentityUsecase` (Task 11), `completeOnboardingBodySchema`, `identityResponseSchema`
  (Task 7), `buildApp` (Task 12).
- Produces: `identityPlugin(app: FastifyInstance): Promise<void>` (Fastify plugin registering `POST
  /identity/onboarding` and `GET /identity/me`) — registered into `app.ts`; nothing later in this
  plan consumes it directly.

- [ ] **Step 1: Write the failing test**

Create `apps/server/test/modules/identity/identity.routes.test.ts`:

```ts
vi.mock("@clerk/fastify", () => ({
  clerkPlugin: async () => {},
  getAuth: vi.fn(),
}));

import { getAuth } from "@clerk/fastify";
import { describe, expect, it, vi } from "vitest";
import { mock } from "vitest-mock-extended";

import { buildApp } from "../../../src/app";
import type { AuditLogService } from "../../../src/infra/audit/audit-log.service";
import type { IdentityService } from "../../../src/modules/identity/identity.service";
import { Role } from "../../../src/shared/enums/role.enum";
import { testEnv } from "../../test-env";

describe("identity routes", () => {
  it("completes onboarding, returns 201, and strips cpfHash from the response", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_1" } as never);

    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.completeOnboarding.mockResolvedValue({
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: Role.USER,
      status: "ACTIVE",
      createdAt: new Date(),
    } as never);
    const auditLogServiceMock = mock<AuditLogService>();

    const app = buildApp(testEnv, { identityService: identityServiceMock, auditLogService: auditLogServiceMock });

    const res = await app.inject({
      method: "POST",
      url: "/identity/onboarding",
      payload: { email: "ana@example.com", username: "ana", cpf: "111.444.777-35", name: "Ana" },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.username).toBe("ana");
    expect(body.cpfHash).toBeUndefined();
    expect(auditLogServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "identity.create", actorId: "identity_1" }),
    );
  });

  it("rejects onboarding without a session", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: null } as never);
    const app = buildApp(testEnv, { identityService: mock<IdentityService>(), auditLogService: mock<AuditLogService>() });

    const res = await app.inject({
      method: "POST",
      url: "/identity/onboarding",
      payload: { email: "x@example.com", username: "xx_user", cpf: "11144477735", name: "X" },
    });

    expect(res.statusCode).toBe(401);
  });

  it("rejects an invalid CPF with 400", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_2" } as never);
    const app = buildApp(testEnv, { identityService: mock<IdentityService>(), auditLogService: mock<AuditLogService>() });

    const res = await app.inject({
      method: "POST",
      url: "/identity/onboarding",
      payload: { email: "b@example.com", username: "bb_user", cpf: "123.456.789-00", name: "B" },
    });

    expect(res.statusCode).toBe(400);
  });

  it("returns the current identity on /identity/me", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_3" } as never);
    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.getByExternalAuthId.mockResolvedValue({
      id: "identity_3",
      email: "c@example.com",
      username: "cc_user",
      name: "C",
      role: Role.USER,
      status: "ACTIVE",
      createdAt: new Date(),
    } as never);

    const app = buildApp(testEnv, { identityService: identityServiceMock, auditLogService: mock<AuditLogService>() });

    const res = await app.inject({ method: "GET", url: "/identity/me" });

    expect(res.statusCode).toBe(200);
    expect(res.json().username).toBe("cc_user");
  });

  it("rejects /identity/me when onboarding is incomplete", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "ext_4" } as never);
    const identityServiceMock = mock<IdentityService>();
    identityServiceMock.getByExternalAuthId.mockResolvedValue(null);

    const app = buildApp(testEnv, { identityService: identityServiceMock, auditLogService: mock<AuditLogService>() });

    const res = await app.inject({ method: "GET", url: "/identity/me" });

    expect(res.statusCode).toBe(403);
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — the routes don't exist, so every request returns 404 instead of the expected status codes.

- [ ] **Step 3: Implement the routes**

Create `apps/server/src/modules/identity/identity.routes.ts`:

```ts
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";

import { requireAuth, requireIdentity } from "../../infra/auth";
import { completeOnboardingUsecase } from "./complete-onboarding.usecase";
import { getCurrentIdentityUsecase } from "./get-current-identity.usecase";
import { completeOnboardingBodySchema, identityResponseSchema } from "./identity.schema";

export async function identityPlugin(app: FastifyInstance): Promise<void> {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.post(
    "/identity/onboarding",
    {
      preHandler: requireAuth,
      schema: {
        summary: "Completa o cadastro local do usuário autenticado",
        description: "Cria o perfil local (CPF hasheado, username) vinculado à sessão já autenticada.",
        tags: ["identity"],
        body: completeOnboardingBodySchema,
        response: { 201: identityResponseSchema },
      },
    },
    async (request, reply) => {
      const identity = await completeOnboardingUsecase(
        { ...request.body, externalAuthId: request.externalAuthId as string },
        { identityService: app.identityService, auditLogService: app.auditLogService },
      );
      reply.code(201).send(identity);
    },
  );

  server.get(
    "/identity/me",
    {
      preHandler: requireIdentity,
      schema: {
        summary: "Retorna o perfil do usuário autenticado",
        tags: ["identity"],
        response: { 200: identityResponseSchema },
      },
    },
    async (request, reply) => {
      const identity = getCurrentIdentityUsecase(request.currentIdentity!);
      reply.send(identity);
    },
  );
}
```

- [ ] **Step 4: Register the plugin in app.ts**

Edit `apps/server/src/app.ts`, add the import (alongside the other module imports):

```ts
import { identityPlugin } from "./modules/identity/identity.routes";
```

Edit `apps/server/src/app.ts`, replace:

```ts
  app.get("/", async () => "OK");

  return app;
```

with:

```ts
  app.get("/", async () => "OK");

  app.register(identityPlugin);

  return app;
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 5 new tests passing (43 total).

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/modules/identity/identity.routes.ts apps/server/src/app.ts apps/server/test/modules/identity/identity.routes.test.ts
git commit -m "feat: add identity routes (onboarding + me)"
```

---

## Task 14: Entrypoint

**Files:**
- Modify: `apps/server/src/index.ts`

**Interfaces:**
- Consumes: `buildApp` (Task 12).
- Produces: nothing — this is the process entrypoint, nothing in this plan depends on it.

- [ ] **Step 1: Replace index.ts**

Replace the full contents of `apps/server/src/index.ts` with:

```ts
import { env } from "@Lost-Pets-v2/env/server";

import { buildApp } from "./app";

const fastify = buildApp(env);

fastify.listen({ port: 3000, host: "0.0.0.0" }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  console.log("Server running on port 3000");
});
```

- [ ] **Step 2: Verify the whole suite and type-check**

Run: `npm run test -w apps/server`
Expected: PASS — all 43 tests passing, 0 failures.

Run: `npm run check-types -w apps/server`
Expected: no TypeScript errors.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/index.ts
git commit -m "feat: wire buildApp into the process entrypoint"
```

---

## Task 15: Admin provisioning script

**Files:**
- Create: `apps/server/scripts/seed-admin.ts`
- Modify: `apps/server/package.json` (add `seed:admin` script)

**Interfaces:**
- Consumes: `IdentityRepository.upsertAdmin` (Task 8), `isValidCpf`/`normalizeCpf` (Task 4), `hashCpf`
  (Task 4), `prisma` (Task 3), `env` (Task 1).
- Produces: nothing — this is an operator-run script, nothing in this plan depends on it.

The spec requires the first admin to be "provisioned outside the normal app flow" — there is no
in-app path to create or promote an admin in this phase (that's a future moderation/admin feature).
This script is that out-of-band path: given the `externalAuthId` of a user who has already signed up
through Clerk (created via the Clerk dashboard or the app's normal sign-up, external to this repo), it
creates (or promotes, if the identity already exists) that person's local `Identity` row with role
`ADMIN`.

Per the `testing` convention, no automated test touches a real database — `upsertAdmin`'s behavior is
already covered by Task 8's repository test. This script itself is a thin CLI wrapper (same precedent
as Task 14's entrypoint, which also has no dedicated test) and is verified manually against the
Docker/QA environment.

- [ ] **Step 1: Add the npm script**

Edit `apps/server/package.json`, add to `scripts`:

```json
"seed:admin": "tsx scripts/seed-admin.ts"
```

- [ ] **Step 2: Implement the script**

Create `apps/server/scripts/seed-admin.ts`:

```ts
import "dotenv/config";

import { env } from "@Lost-Pets-v2/env/server";

import { hashCpf } from "../src/infra/crypto/hash-cpf";
import { prisma } from "../src/infra/db/prisma";
import { isValidCpf, normalizeCpf } from "../src/modules/identity/cpf";
import { IdentityRepository } from "../src/modules/identity/identity.repository";

function requireEnvVar(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return value;
}

async function main(): Promise<void> {
  // ADMIN_EXTERNAL_AUTH_ID must be the Clerk user id (e.g. "user_...") of an account that has
  // already signed up through Clerk — this script does not create Clerk sessions, only the local
  // Identity profile layered on top of one.
  const externalAuthId = requireEnvVar("ADMIN_EXTERNAL_AUTH_ID");
  const email = requireEnvVar("ADMIN_EMAIL");
  const username = requireEnvVar("ADMIN_USERNAME");
  const name = requireEnvVar("ADMIN_NAME");
  const rawCpf = requireEnvVar("ADMIN_CPF");

  if (!isValidCpf(rawCpf)) {
    throw new Error("ADMIN_CPF inválido");
  }

  const cpfHash = hashCpf(normalizeCpf(rawCpf), env.CPF_HASH_SECRET);
  const repository = new IdentityRepository(prisma);

  const admin = await repository.upsertAdmin({ externalAuthId, email, username, name, cpfHash });

  console.log(`Identidade ${admin.username} (${admin.id}) provisionada como ADMIN.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
```

- [ ] **Step 3: Verify types compile**

Run: `npm run check-types -w apps/server`
Expected: no TypeScript errors.

- [ ] **Step 4: Manually verify against the QA/Docker environment**

Run: `npm run db:start` (if not already running)
Run (with real values, against your local/QA Postgres):

```bash
ADMIN_EXTERNAL_AUTH_ID=user_xxx ADMIN_EMAIL=admin@example.com ADMIN_USERNAME=admin ADMIN_NAME="Admin" ADMIN_CPF=111.444.777-35 npm run seed:admin -w apps/server
```

Expected: console prints `Identidade admin (<uuid>) provisionada como ADMIN.`; running the same command
again (idempotency) prints the same identity id instead of failing.

- [ ] **Step 5: Commit**

```bash
git add apps/server/scripts/seed-admin.ts apps/server/package.json
git commit -m "feat: add admin provisioning script"
```

---

## Task 16: Derive onboarding email from the verified Clerk session

**Added after the final whole-branch review** (see that review's Important finding #2): `POST
/identity/onboarding` originally accepted `email` in the request body and trusted it as-is. That's
bounded (the row still keys off the verified `externalAuthId`, and uniqueness is still enforced), but
it lets a user's local profile diverge from the email tied to their real Clerk login. The user asked
to fix this before merging: derive `email` from the authenticated Clerk account instead of the client
body.

**Files:**
- Modify: `apps/server/src/modules/identity/identity.schema.ts` (drop `email` from
  `completeOnboardingBodySchema`)
- Modify: `apps/server/src/modules/identity/identity.service.ts` (widen `completeOnboarding`'s input
  type to require `email` from the caller)
- Modify: `apps/server/src/modules/identity/complete-onboarding.usecase.ts` (same type widening)
- Modify: `apps/server/src/infra/auth.ts` (add `getVerifiedEmail`)
- Modify: `apps/server/src/modules/identity/identity.routes.ts` (call `getVerifiedEmail`, pass its
  result into the usecase)
- Modify: `apps/server/test/modules/identity/identity.schema.test.ts`
- Modify: `apps/server/test/modules/identity/identity.routes.test.ts`
- Test: `apps/server/test/infra/auth.test.ts` (new case for `getVerifiedEmail`)

**Interfaces:**
- Consumes: `clerkClient` (from `@clerk/fastify`, already installed — the same package `getAuth` comes
  from).
- Produces: `getVerifiedEmail(externalAuthId: string): Promise<string>` (Task-13-consumed by
  `identity.routes.ts`). Changes `completeOnboardingBodySchema`'s shape (drops `email`) and
  `IdentityService.completeOnboarding`/`completeOnboardingUsecase`'s input type (now requires `email`
  as a caller-supplied field alongside `externalAuthId`, not sourced from `CompleteOnboardingDto`).

- [ ] **Step 1: Write the failing test for `getVerifiedEmail`**

Edit `apps/server/test/infra/auth.test.ts`, add to the top-of-file mock factory (replace the existing
`vi.mock("@clerk/fastify", ...)` block):

```ts
vi.mock("@clerk/fastify", () => ({
  getAuth: vi.fn(),
  clerkClient: { users: { getUser: vi.fn() } },
}));
```

Add the import (alongside the existing `getAuth` import):

```ts
import { clerkClient, getAuth } from "@clerk/fastify";
```

Add a new `describe` block:

```ts
describe("getVerifiedEmail", () => {
  it("returns the Clerk account's primary email", async () => {
    vi.mocked(clerkClient.users.getUser).mockResolvedValue({
      primaryEmailAddress: { emailAddress: "ana@example.com" },
    } as never);

    const email = await getVerifiedEmail("ext_1");

    expect(email).toBe("ana@example.com");
    expect(clerkClient.users.getUser).toHaveBeenCalledWith("ext_1");
  });

  it("throws ForbiddenError when the Clerk account has no verified email", async () => {
    vi.mocked(clerkClient.users.getUser).mockResolvedValue({
      primaryEmailAddress: null,
    } as never);

    await expect(getVerifiedEmail("ext_2")).rejects.toBeInstanceOf(ForbiddenError);
  });
});
```

Add `getVerifiedEmail` to the existing import from `../../src/infra/auth`.

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `getVerifiedEmail` is not exported by `../../src/infra/auth`.

- [ ] **Step 3: Implement `getVerifiedEmail`**

Edit `apps/server/src/infra/auth.ts`, change the import line:

```ts
import { clerkClient, getAuth } from "@clerk/fastify";
```

Add, after `requireAuth`:

```ts
export async function getVerifiedEmail(externalAuthId: string): Promise<string> {
  const clerkUser = await clerkClient.users.getUser(externalAuthId);
  const email = clerkUser.primaryEmailAddress?.emailAddress;
  if (!email) {
    throw new ForbiddenError("Conta não possui e-mail verificado");
  }
  return email;
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 2 new tests passing (45 total).

- [ ] **Step 5: Drop `email` from the onboarding body schema**

Edit `apps/server/src/modules/identity/identity.schema.ts`, remove the `email` line from
`completeOnboardingBodySchema` (leave `createIdentitySchema` and `identityResponseSchema`
untouched — both still need `email`, just no longer sourced from the client body):

```ts
export const completeOnboardingBodySchema = z.object({
  username: z.string().min(3).max(32).describe("Nome de usuário único"),
  cpf: z
    .string()
    .min(11)
    .refine((value) => isValidCpf(value), { message: "CPF inválido" })
    .transform((value) => normalizeCpf(value))
    .describe("CPF do usuário (com ou sem formatação)"),
  name: z.string().min(1).describe("Nome completo"),
});
```

- [ ] **Step 6: Update the schema test**

Edit `apps/server/test/modules/identity/identity.schema.test.ts`, remove `email` from both payload
objects passed to `completeOnboardingBodySchema.parse(...)` in the `describe("completeOnboardingBodySchema", ...)`
block (the `identityResponseSchema` tests are unaffected — that schema still has `email`, unrelated to
this change).

- [ ] **Step 7: Widen the service and usecase input types**

Edit `apps/server/src/modules/identity/identity.service.ts`, change the method signature:

```ts
async completeOnboarding(
  input: CompleteOnboardingDto & { externalAuthId: string; email: string },
): Promise<IdentityDto> {
```

(body unchanged — it already reads `input.email`).

Edit `apps/server/src/modules/identity/complete-onboarding.usecase.ts`, change the function signature:

```ts
export async function completeOnboardingUsecase(
  input: CompleteOnboardingDto & { externalAuthId: string; email: string },
  deps: CompleteOnboardingUsecaseDeps,
): Promise<IdentityDto> {
```

(body unchanged).

- [ ] **Step 8: Run check-types**

Run: `npm run check-types -w apps/server`
Expected: no new errors from `identity.service.ts`/`complete-onboarding.usecase.ts` themselves — but
`identity.routes.ts` will now fail to compile (it still spreads `request.body` expecting `email` to
flow through, which no longer exists on the narrowed `CompleteOnboardingDto`). That's expected — fixed
in the next step.

- [ ] **Step 9: Wire `getVerifiedEmail` into the onboarding route**

Edit `apps/server/src/modules/identity/identity.routes.ts`, change the import:

```ts
import { getVerifiedEmail, requireAuth, requireIdentity } from "../../infra/auth";
```

Replace the onboarding route's `schema.description` and handler:

```ts
        description:
          "Cria o perfil local (CPF hasheado, username) vinculado à sessão já autenticada. O e-mail do perfil é obtido da conta Clerk autenticada, não do corpo da requisição.",
```

```ts
    async (request, reply) => {
      const email = await getVerifiedEmail(request.externalAuthId as string);
      const identity = await completeOnboardingUsecase(
        { ...request.body, externalAuthId: request.externalAuthId as string, email },
        { identityService: app.identityService, auditLogService: app.auditLogService },
      );
      reply.code(201).send(identity);
    },
```

- [ ] **Step 10: Update the route test**

Edit `apps/server/test/modules/identity/identity.routes.test.ts`:

Replace the top-of-file mock:

```ts
vi.mock("@clerk/fastify", () => ({
  clerkPlugin: async () => {},
  getAuth: vi.fn(),
  clerkClient: { users: { getUser: vi.fn() } },
}));
```

Update the import:

```ts
import { clerkClient, getAuth } from "@clerk/fastify";
```

In the `"completes onboarding, returns 201, and strips cpfHash from the response"` test, add before
the `app.inject(...)` call:

```ts
    vi.mocked(clerkClient.users.getUser).mockResolvedValue({
      primaryEmailAddress: { emailAddress: "ana@example.com" },
    } as never);
```

and remove `email: "ana@example.com"` from the request `payload` object (the body schema no longer
accepts it as a meaningful field — the assertion on `body.username` and the audit-log call already
covers what this test needs).

- [ ] **Step 11: Run the full suite and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — all 45 tests passing, 0 failures.

Run: `npm run check-types -w apps/server`
Expected: no TypeScript errors.

- [ ] **Step 12: Commit**

```bash
git add apps/server/src/modules/identity/identity.schema.ts apps/server/src/modules/identity/identity.service.ts apps/server/src/modules/identity/complete-onboarding.usecase.ts apps/server/src/infra/auth.ts apps/server/src/modules/identity/identity.routes.ts apps/server/test/modules/identity/identity.schema.test.ts apps/server/test/modules/identity/identity.routes.test.ts apps/server/test/infra/auth.test.ts
git commit -m "fix: derive onboarding email from the verified Clerk session, not the request body"
```

---

## Task 17: Identify the duplicated field in onboarding conflict errors

**Added after the final whole-branch review** (see that review's Important finding #1): the product
spec ([2026-07-20-lost-pets-platform-design.md](../specs/2026-07-20-lost-pets-platform-design.md),
"Tratamento de erros e validação") requires: *"Cadastro com email/username/CPF já existentes retorna
erro claro identificando o campo duplicado."* `IdentityRepository.create`/`upsertAdmin` currently throw
a generic `ConflictError("E-mail, username ou CPF já cadastrado")` regardless of which field actually
collided — even though Prisma's `P2002` error already carries `meta.target` naming the exact column.

**Files:**
- Modify: `apps/server/src/modules/identity/identity.repository.ts`
- Modify: `apps/server/test/modules/identity/identity.repository.test.ts`

**Interfaces:**
- No public signature changes — `create`/`upsertAdmin` still return `Promise<IdentityDto>` and still
  throw `ConflictError` on a unique-constraint violation. Only the thrown error's `message` changes to
  name the field.

- [ ] **Step 1: Update the failing assertions**

Edit `apps/server/test/modules/identity/identity.repository.test.ts`, replace the `"translates a unique
constraint violation into ConflictError on create"` test body's assertion:

```ts
    await expect(
      repository.create({
        externalAuthId: "ext_2",
        email: "dup@example.com",
        username: "dup",
        name: "Dup",
        cpfHash: "hash2",
      }),
    ).rejects.toThrow("E-mail já cadastrado");
```

Replace the `"translates a unique constraint violation into ConflictError on upsertAdmin"` test body's
assertion:

```ts
    await expect(
      repository.upsertAdmin({
        externalAuthId: "ext_admin_2",
        email: "admin2@example.com",
        username: "dupadmin",
        name: "Dup Admin",
        cpfHash: "hash3",
      }),
    ).rejects.toThrow("Nome de usuário já cadastrado por outra identidade");
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — both assertions fail because the thrown message is still the old generic one.

- [ ] **Step 3: Implement field-specific conflict messages**

Edit `apps/server/src/modules/identity/identity.repository.ts`, replace the `isUniqueConstraintViolation`
helper and both catch blocks:

```ts
function isUniqueConstraintViolation(error: unknown): error is { code: "P2002"; meta?: { target?: string[] } } {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";
}

const UNIQUE_FIELD_LABELS: Record<string, string> = {
  email: "E-mail",
  username: "Nome de usuário",
  cpfHash: "CPF",
};

function uniqueFieldLabel(error: { meta?: { target?: string[] } }): string {
  const field = error.meta?.target?.[0];
  return (field && UNIQUE_FIELD_LABELS[field]) ?? "Dado";
}
```

In `create`'s catch block:

```ts
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new ConflictError(`${uniqueFieldLabel(error)} já cadastrado`);
      }
      throw error;
    }
```

In `upsertAdmin`'s catch block:

```ts
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new ConflictError(`${uniqueFieldLabel(error)} já cadastrado por outra identidade`);
      }
      throw error;
    }
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — all tests passing (same count as before this task; no test was added, two were
strengthened).

Run: `npm run check-types -w apps/server`
Expected: no TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/identity/identity.repository.ts apps/server/test/modules/identity/identity.repository.test.ts
git commit -m "fix: identify the duplicated field in identity conflict errors"
```

---

## Self-Review Notes

- **Spec coverage:** cadastro/onboarding com CPF hash + unicidade de email/username/CPF → Tasks 3, 4,
  7, 8, 9, 13. Papéis (`USER`/`MODERATOR`/`ADMIN`) e status de conta (`ACTIVE`/`SUSPENDED`/`BANNED`) →
  Tasks 3, 10. Primeiro admin provisionado fora do fluxo normal do app → Tasks 8, 15. Auditoria
  append-only, cross-cutting infra, escrita pelo usecase → Tasks 5, 6, 11 (per the `logging` skill's
  2026-07-20 revision recording why `AuditLog` is no longer deferred). Guarda de sessão + perfil
  completo para "toda rota exige sessão válida e `User` totalmente cadastrado" → Tasks 10, 13. Camadas
  `route → usecase → service → repository`, DI via `app.decorate`, DTO via `z.infer`, enum via Prisma +
  wrapper, exception handler global (corrected to handle Fastify's real validation-error shape, not a
  bare `ZodError`), response schema obrigatório, Swagger docs, testes mockando cada colaborador direto
  — applied throughout per the loaded skills. Web onboarding UI and the remaining domains (posts,
  search, messaging, moderation) are explicitly out of scope, as scoped during brainstorming.
- **Placeholder scan:** none found — every step has complete, runnable code.
- **Type consistency:** `IdentityRepository`, `IdentityService`, `AuditLogRepository`,
  `AuditLogService`, `completeOnboardingUsecase`, `getCurrentIdentityUsecase`, `requireAuth`,
  `requireIdentity`, `requireRole`, `formatErrorResponse`, `buildApp`, `hashCpf`, `normalizeCpf`,
  `isValidCpf`, and every DTO/schema name are spelled identically everywhere they're produced and
  consumed across tasks, including the new `upsertAdmin` method threaded from Task 8 through Task 15.
