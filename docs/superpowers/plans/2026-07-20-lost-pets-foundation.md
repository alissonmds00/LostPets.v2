# Lost Pets Platform — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the foundation layer of the lost-pets platform: local user profiles with hashed CPF, role-based access (user/moderator/admin), an append-only audit log, and the auth guards every future feature (posts, messaging, moderation) will build on.

**Architecture:** Modular monolith inside `apps/server`. Each business domain lives in its own folder under `apps/server/src/modules/*` (routes + service, no cross-module imports except through exported functions). Cross-cutting concerns (auth guards, error mapping, shared errors) live under `apps/server/src/plugins` and `apps/server/src/lib`. The Prisma schema (in `packages/db`) is split into one file per domain. This plan intentionally stops at the API layer — the web app's custom sign-up UI is out of scope here and will be built in a later plan once the onboarding API this plan produces is stable.

**Tech Stack:** Fastify 5, Prisma 7 (`@prisma/adapter-pg`), Postgres, Zod 4, `@clerk/fastify` (existing), Vitest (new — no test runner exists in the repo yet).

## Global Constraints

- Architecture is a modular monolith: one folder per domain under `apps/server/src/modules`, no module reaching into another module's internals.
- CPF is never stored in plain text — only an HMAC-SHA256 hash (`cpfHash`), keyed by a server-only secret.
- `AuditLog` is append-only: no update or delete function may ever be written against that table.
- Uniqueness of `email`, `username`, and `cpfHash` is enforced at the database level (`@unique` in Prisma), not only in application code, so it holds under concurrent requests.
- Every protected route requires a valid session AND a completed local profile, except the onboarding endpoint itself, which only requires a valid session.

## Prerequisites (one-time, before Task 1)

1. Postgres running locally: `npm run db:start`
2. Schema pushed at least once so the dev database exists (re-run after Task 4 too): `npm run db:push`

---

## Task 1: Test runner + CPF validation

**Files:**
- Create: `apps/server/vitest.config.ts`
- Create: `apps/server/vitest.setup.ts`
- Create: `apps/server/.env.test`
- Modify: `apps/server/package.json` (add `vitest` devDependency + `test`/`test:watch` scripts)
- Modify: `package.json` (root — add `"test": "turbo run test"`)
- Modify: `turbo.json` (add `test` task)
- Create: `apps/server/src/lib/cpf.ts`
- Test: `apps/server/src/lib/cpf.test.ts`

**Interfaces:**
- Produces: `normalizeCpf(raw: string): string`, `isValidCpf(raw: string): boolean` — used by Task 7 (`user-service.ts`).

- [ ] **Step 1: Add Vitest and scripts**

Edit `apps/server/package.json`, add to `devDependencies`:

```json
"vitest": "^3.2.4"
```

Add to `scripts`:

```json
"test": "vitest run",
"test:watch": "vitest"
```

Run: `npm install`
Expected: install completes, `vitest` present in `apps/server/node_modules/.bin`.

- [ ] **Step 2: Add root test script and turbo task**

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

- [ ] **Step 3: Create the test env file and Vitest config**

Create `apps/server/.env.test`:

```
CLERK_SECRET_KEY=test_clerk_secret_key
CLERK_PUBLISHABLE_KEY=test_clerk_publishable_key
CORS_ORIGIN=http://localhost:3001
DATABASE_URL=postgresql://postgres:password@localhost:5432/Lost-Pets-v2
CPF_HASH_SECRET=test-cpf-hash-secret-value
NODE_ENV=test
```

Create `apps/server/vitest.setup.ts`:

```ts
import { fileURLToPath } from "node:url";
import path from "node:path";

import { config } from "dotenv";

config({ path: path.join(fileURLToPath(new URL(".", import.meta.url)), ".env.test") });
```

Create `apps/server/vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
  },
});
```

- [ ] **Step 4: Write the failing test for CPF validation**

Create `apps/server/src/lib/cpf.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { isValidCpf, normalizeCpf } from "./cpf";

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

- [ ] **Step 5: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './cpf'` (file does not exist yet).

- [ ] **Step 6: Implement CPF validation**

Create `apps/server/src/lib/cpf.ts`:

```ts
export function normalizeCpf(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function isValidCpf(raw: string): boolean {
  const cpf = normalizeCpf(raw);
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  const digits = cpf.split("").map(Number);

  // Módulo 11 conforme o algoritmo de cálculo dos dígitos verificadores
  // publicado pela Receita Federal: resto = (soma * 10) % 11; dígito = resto === 10 ? 0 : resto.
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

- [ ] **Step 7: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 7 tests passing.

- [ ] **Step 8: Commit**

```bash
git add apps/server/package.json apps/server/vitest.config.ts apps/server/vitest.setup.ts apps/server/.env.test apps/server/src/lib/cpf.ts apps/server/src/lib/cpf.test.ts package.json turbo.json package-lock.json
git commit -m "test: add vitest runner and CPF validation utility"
```

---

## Task 2: CPF hashing

**Files:**
- Modify: `packages/env/src/server.ts` (add `CPF_HASH_SECRET`)
- Modify: `apps/server/.env` (add blank `CPF_HASH_SECRET=` line for local dev)
- Create: `apps/server/src/lib/cpf-hash.ts`
- Test: `apps/server/src/lib/cpf-hash.test.ts`

**Interfaces:**
- Consumes: none from earlier tasks.
- Produces: `hashCpf(cpf: string): string` — used by Task 7 (`user-service.ts`).

- [ ] **Step 1: Add the env var**

Edit `packages/env/src/server.ts`, add to the `server` object (after `CLERK_PUBLISHABLE_KEY`):

```ts
CPF_HASH_SECRET: z.string().min(16),
```

Edit `apps/server/.env`, add a new line:

```
CPF_HASH_SECRET=
```

- [ ] **Step 2: Write the failing test**

Create `apps/server/src/lib/cpf-hash.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { hashCpf } from "./cpf-hash";

describe("hashCpf", () => {
  it("produces the same hash for the same input", () => {
    expect(hashCpf("11144477735")).toBe(hashCpf("11144477735"));
  });

  it("produces different hashes for different input", () => {
    expect(hashCpf("11144477735")).not.toBe(hashCpf("52998224725"));
  });

  it("produces a 64-character hex string", () => {
    expect(hashCpf("11144477735")).toMatch(/^[0-9a-f]{64}$/);
  });
});
```

- [ ] **Step 3: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './cpf-hash'`.

- [ ] **Step 4: Implement CPF hashing**

Create `apps/server/src/lib/cpf-hash.ts`:

```ts
import { createHmac } from "node:crypto";

import { env } from "@Lost-Pets-v2/env/server";

export function hashCpf(cpf: string): string {
  return createHmac("sha256", env.CPF_HASH_SECRET).update(cpf).digest("hex");
}
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 3 new tests passing (10 total).

- [ ] **Step 6: Commit**

```bash
git add packages/env/src/server.ts apps/server/.env apps/server/src/lib/cpf-hash.ts apps/server/src/lib/cpf-hash.test.ts
git commit -m "feat: add deterministic CPF hashing utility"
```

---

## Task 3: Shared errors + global error handler

**Files:**
- Create: `apps/server/src/lib/errors.ts`
- Create: `apps/server/src/plugins/error-handler.ts`
- Test: `apps/server/src/plugins/error-handler.test.ts`

**Interfaces:**
- Produces: `AppError`, `ValidationError`, `ConflictError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError` classes — used by Tasks 6, 7, 8. `registerErrorHandler(fastify: FastifyInstance): void` — used by Tasks 9, 10.

- [ ] **Step 1: Write the failing test**

Create `apps/server/src/plugins/error-handler.test.ts`:

```ts
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ConflictError, ValidationError } from "../lib/errors";
import { registerErrorHandler } from "./error-handler";

function buildTestApp() {
  const app = Fastify();
  registerErrorHandler(app);

  app.get("/boom/conflict", async () => {
    throw new ConflictError("email", "email já cadastrado");
  });
  app.get("/boom/validation", async () => {
    throw new ValidationError("invalid_cpf", "CPF inválido");
  });
  app.get("/boom/zod", async () => {
    z.object({ name: z.string() }).parse({});
  });
  app.get("/boom/unknown", async () => {
    throw new Error("unexpected");
  });

  return app;
}

describe("registerErrorHandler", () => {
  it("maps ConflictError to 409", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/boom/conflict" });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: "conflict:email" });
  });

  it("maps ValidationError to 400", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/boom/validation" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "invalid_cpf" });
  });

  it("maps ZodError to 400", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/boom/zod" });
    expect(res.statusCode).toBe(400);
  });

  it("maps unknown errors to 500", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/boom/unknown" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: "internal_error" });
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module '../lib/errors'`.

- [ ] **Step 3: Implement the error classes**

Create `apps/server/src/lib/errors.ts`:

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

export class ValidationError extends AppError {
  constructor(code: string, message: string) {
    super(400, code, message);
  }
}

export class ConflictError extends AppError {
  readonly field: string;

  constructor(field: string, message: string) {
    super(409, `conflict:${field}`, message);
    this.field = field;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Autenticação necessária") {
    super(401, "unauthorized", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Acesso não permitido") {
    super(403, "forbidden", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso não encontrado") {
    super(404, "not_found", message);
  }
}
```

- [ ] **Step 4: Implement the global error handler**

Create `apps/server/src/plugins/error-handler.ts`:

```ts
import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";

import { AppError } from "../lib/errors";

export function registerErrorHandler(fastify: FastifyInstance): void {
  fastify.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      reply.code(error.statusCode).send({ error: error.code, message: error.message });
      return;
    }

    if (error instanceof ZodError) {
      reply.code(400).send({
        error: "invalid_body",
        message: error.issues.map((issue) => issue.message).join(", "),
      });
      return;
    }

    fastify.log.error(error);
    reply.code(500).send({ error: "internal_error", message: "Erro interno" });
  });
}
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 4 new tests passing (14 total).

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/lib/errors.ts apps/server/src/plugins/error-handler.ts apps/server/src/plugins/error-handler.test.ts
git commit -m "feat: add shared error types and global Fastify error handler"
```

---

## Task 4: Prisma schema — User and AuditLog

**Files:**
- Create: `packages/db/prisma/schema/user.prisma`
- Create: `packages/db/prisma/schema/audit_log.prisma`
- Modify: `packages/db/src/index.ts` (re-export generated types)
- Test: `apps/server/src/modules/users/user-schema.integration.test.ts`

**Interfaces:**
- Produces: Prisma models `User` (fields: `id`, `externalAuthId`, `email`, `username`, `name`, `cpfHash`, `phone`, `whatsapp`, `role: UserRole`, `status: UserStatus`, `createdAt`, `updatedAt`) and `AuditLog` (fields: `id`, `actorId`, `action`, `entityType`, `entityId`, `metadata`, `createdAt`); types re-exported from `@Lost-Pets-v2/db`. Used by every later task.

- [ ] **Step 1: Write the failing test**

Create directory `apps/server/src/modules/users/` and the test file `apps/server/src/modules/users/user-schema.integration.test.ts`:

```ts
import { randomUUID } from "node:crypto";

import prisma from "@Lost-Pets-v2/db";
import { afterEach, describe, expect, it } from "vitest";

describe("User and AuditLog schema", () => {
  const createdUserIds: string[] = [];

  afterEach(async () => {
    // test cleanup only — audit logs are otherwise never deleted by application code
    await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    createdUserIds.length = 0;
  });

  it("creates a user with default role and status", async () => {
    const suffix = randomUUID();
    const user = await prisma.user.create({
      data: {
        externalAuthId: `ext_${suffix}`,
        email: `schema-${suffix}@example.com`,
        username: `schema_${suffix}`,
        name: "Schema Test",
        cpfHash: `hash_${suffix}`,
      },
    });
    createdUserIds.push(user.id);

    expect(user.role).toBe("user");
    expect(user.status).toBe("active");
  });

  it("rejects a duplicate email at the database level", async () => {
    const suffix = randomUUID();
    const email = `dup-${suffix}@example.com`;

    const first = await prisma.user.create({
      data: {
        externalAuthId: `ext_a_${suffix}`,
        email,
        username: `dup_a_${suffix}`,
        name: "Dup A",
        cpfHash: `hash_a_${suffix}`,
      },
    });
    createdUserIds.push(first.id);

    await expect(
      prisma.user.create({
        data: {
          externalAuthId: `ext_b_${suffix}`,
          email,
          username: `dup_b_${suffix}`,
          name: "Dup B",
          cpfHash: `hash_b_${suffix}`,
        },
      }),
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — TypeScript error, `Property 'user' does not exist` (the `User` model doesn't exist in the generated client yet).

- [ ] **Step 3: Add the Prisma models**

Create `packages/db/prisma/schema/user.prisma`:

```prisma
enum UserRole {
  user
  moderator
  admin
}

enum UserStatus {
  active
  suspended
  banned
}

model User {
  id             String     @id @default(uuid())
  externalAuthId String     @unique
  email          String     @unique
  username       String     @unique
  name           String
  cpfHash        String     @unique
  phone          String?
  whatsapp       String?
  role           UserRole   @default(user)
  status         UserStatus @default(active)
  createdAt      DateTime   @default(now())
  updatedAt      DateTime   @updatedAt

  auditLogs AuditLog[]

  @@map("users")
}
```

Create `packages/db/prisma/schema/audit_log.prisma`:

```prisma
model AuditLog {
  id         String   @id @default(uuid())
  actorId    String
  actor      User     @relation(fields: [actorId], references: [id])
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

- [ ] **Step 4: Re-export generated types from the db package**

Edit `packages/db/src/index.ts`, add after the `PrismaClient` import:

```ts
export * from "../prisma/generated/client";
```

- [ ] **Step 5: Push the schema and regenerate the client**

Run: `npm run db:push`
Expected: output ends with `Your database is now in sync with your Prisma schema.`

Run: `npm run db:generate`
Expected: output ends with `Generated Prisma Client`.

- [ ] **Step 6: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 2 new tests passing (16 total).

- [ ] **Step 7: Commit**

```bash
git add packages/db/prisma/schema/user.prisma packages/db/prisma/schema/audit_log.prisma packages/db/src/index.ts apps/server/src/modules/users/user-schema.integration.test.ts
git commit -m "feat: add User and AuditLog Prisma models"
```

---

## Task 5: Audit log service

**Files:**
- Create: `apps/server/src/modules/audit/audit-service.ts`
- Test: `apps/server/src/modules/audit/audit-service.test.ts`

**Interfaces:**
- Consumes: `prisma` default export from `@Lost-Pets-v2/db` (Task 4).
- Produces: `recordAuditLog(input: { actorId: string; action: string; entityType: string; entityId: string; metadata?: Record<string, unknown> }): Promise<AuditLog>` — used by Task 7 (`user-service.ts`) and all future modules that need audit entries.

- [ ] **Step 1: Write the failing test**

Create `apps/server/src/modules/audit/audit-service.test.ts`:

```ts
import { randomUUID } from "node:crypto";

import prisma from "@Lost-Pets-v2/db";
import { afterEach, describe, expect, it } from "vitest";

import { recordAuditLog } from "./audit-service";

describe("recordAuditLog", () => {
  const createdUserIds: string[] = [];

  afterEach(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    createdUserIds.length = 0;
  });

  it("persists an audit entry with the given action and metadata", async () => {
    const suffix = randomUUID();
    const user = await prisma.user.create({
      data: {
        externalAuthId: `ext_${suffix}`,
        email: `audit-${suffix}@example.com`,
        username: `audit_${suffix}`,
        name: "Audit Test",
        cpfHash: `hash_${suffix}`,
      },
    });
    createdUserIds.push(user.id);

    const log = await recordAuditLog({
      actorId: user.id,
      action: "user.create",
      entityType: "User",
      entityId: user.id,
      metadata: { username: user.username },
    });

    const stored = await prisma.auditLog.findUnique({ where: { id: log.id } });
    expect(stored?.action).toBe("user.create");
    expect(stored?.entityType).toBe("User");
    expect(stored?.metadata).toEqual({ username: user.username });
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './audit-service'`.

- [ ] **Step 3: Implement the audit service**

Create `apps/server/src/modules/audit/audit-service.ts`:

```ts
import prisma from "@Lost-Pets-v2/db";

export interface AuditLogInput {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(input: AuditLogInput) {
  return prisma.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: input.metadata,
    },
  });
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 1 new test passing (17 total).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/audit/audit-service.ts apps/server/src/modules/audit/audit-service.test.ts
git commit -m "feat: add append-only audit log service"
```

---

## Task 6: Session guard

**Files:**
- Create: `apps/server/src/types/fastify.d.ts`
- Create: `apps/server/src/plugins/require-session.ts`
- Test: `apps/server/src/plugins/require-session.test.ts`

**Interfaces:**
- Consumes: `UnauthorizedError` from `../lib/errors` (Task 3).
- Produces: `requireSession(request: FastifyRequest, reply: FastifyReply): Promise<void>` (throws `UnauthorizedError` if unauthenticated, otherwise sets `request.externalAuthId`) — used by Tasks 8, 9, 10. `FastifyRequest.externalAuthId?: string` type augmentation — used by Tasks 8, 9.

- [ ] **Step 1: Add the Fastify type augmentation**

Create `apps/server/src/types/fastify.d.ts`:

```ts
import "fastify";

declare module "fastify" {
  interface FastifyRequest {
    externalAuthId?: string;
  }
}
```

- [ ] **Step 2: Write the failing test**

Create `apps/server/src/plugins/require-session.test.ts`:

```ts
vi.mock("@clerk/fastify", () => ({
  getAuth: vi.fn(),
}));

import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it, vi } from "vitest";

import { getAuth } from "@clerk/fastify";
import { UnauthorizedError } from "../lib/errors";
import { requireSession } from "./require-session";

describe("requireSession", () => {
  it("sets externalAuthId when a session exists", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: "user_123" } as never);
    const request = {} as FastifyRequest;

    await requireSession(request, {} as FastifyReply);

    expect(request.externalAuthId).toBe("user_123");
  });

  it("throws UnauthorizedError when there is no session", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: null } as never);
    const request = {} as FastifyRequest;

    await expect(requireSession(request, {} as FastifyReply)).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
```

- [ ] **Step 3: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './require-session'`.

- [ ] **Step 4: Implement the session guard**

Create `apps/server/src/plugins/require-session.ts`:

```ts
import { getAuth } from "@clerk/fastify";
import type { FastifyReply, FastifyRequest } from "fastify";

import { UnauthorizedError } from "../lib/errors";

export async function requireSession(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const { userId } = getAuth(request);
  if (!userId) {
    throw new UnauthorizedError();
  }
  request.externalAuthId = userId;
}
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 2 new tests passing (19 total).

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/types/fastify.d.ts apps/server/src/plugins/require-session.ts apps/server/src/plugins/require-session.test.ts
git commit -m "feat: add session guard backed by the external auth provider"
```

---

## Task 7: User onboarding service

**Files:**
- Create: `apps/server/src/modules/users/user-service.ts`
- Test: `apps/server/src/modules/users/user-service.test.ts`

**Interfaces:**
- Consumes: `normalizeCpf`, `isValidCpf` (Task 1), `hashCpf` (Task 2), `ConflictError`, `ValidationError` (Task 3), `recordAuditLog` (Task 5).
- Produces: `completeOnboarding(input: { externalAuthId: string; email: string; username: string; cpf: string; name: string }): Promise<User>`, `getUserByExternalAuthId(externalAuthId: string): Promise<User | null>` — used by Task 8 (`require-user.ts`) and Task 9 (`user-routes.ts`).

- [ ] **Step 1: Write the failing test**

Create `apps/server/src/modules/users/user-service.test.ts`:

```ts
import { randomUUID } from "node:crypto";

import prisma from "@Lost-Pets-v2/db";
import { afterEach, describe, expect, it } from "vitest";

import { ConflictError, ValidationError } from "../../lib/errors";
import { completeOnboarding, getUserByExternalAuthId } from "./user-service";

describe("completeOnboarding", () => {
  const createdUserIds: string[] = [];

  afterEach(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    createdUserIds.length = 0;
  });

  it("creates a user and records an audit log entry", async () => {
    const suffix = randomUUID();
    const user = await completeOnboarding({
      externalAuthId: `ext_${suffix}`,
      email: `svc-${suffix}@example.com`,
      username: `svc_${suffix}`,
      cpf: "111.444.777-35",
      name: "Service Test",
    });
    createdUserIds.push(user.id);

    expect(user.cpfHash).not.toBe("11144477735");

    const auditEntries = await prisma.auditLog.findMany({ where: { actorId: user.id } });
    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0]?.action).toBe("user.create");
  });

  it("rejects an invalid CPF", async () => {
    await expect(
      completeOnboarding({
        externalAuthId: `ext_${randomUUID()}`,
        email: `invalid-${randomUUID()}@example.com`,
        username: `invalid_${randomUUID()}`,
        cpf: "123.456.789-00",
        name: "Invalid CPF",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a duplicate email", async () => {
    const suffix = randomUUID();
    const email = `dupsvc-${suffix}@example.com`;

    const first = await completeOnboarding({
      externalAuthId: `ext_a_${suffix}`,
      email,
      username: `dupsvc_a_${suffix}`,
      cpf: "111.444.777-35",
      name: "Dup A",
    });
    createdUserIds.push(first.id);

    await expect(
      completeOnboarding({
        externalAuthId: `ext_b_${suffix}`,
        email,
        username: `dupsvc_b_${suffix}`,
        cpf: "529.982.247-25",
        name: "Dup B",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("rejects concurrent duplicate signups for the same email", async () => {
    const suffix = randomUUID();
    const email = `race-${suffix}@example.com`;

    const results = await Promise.allSettled([
      completeOnboarding({
        externalAuthId: `ext_race_a_${suffix}`,
        email,
        username: `race_a_${suffix}`,
        cpf: "111.444.777-35",
        name: "Race A",
      }),
      completeOnboarding({
        externalAuthId: `ext_race_b_${suffix}`,
        email,
        username: `race_b_${suffix}`,
        cpf: "529.982.247-25",
        name: "Race B",
      }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    if (fulfilled[0]?.status === "fulfilled") {
      createdUserIds.push(fulfilled[0].value.id);
    }
  });

  it("returns null when no local profile exists for the external auth id", async () => {
    const user = await getUserByExternalAuthId(`ext_missing_${randomUUID()}`);
    expect(user).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './user-service'`.

- [ ] **Step 3: Implement the user service**

Create `apps/server/src/modules/users/user-service.ts`:

```ts
import prisma from "@Lost-Pets-v2/db";

import { hashCpf } from "../../lib/cpf-hash";
import { isValidCpf, normalizeCpf } from "../../lib/cpf";
import { ConflictError, ValidationError } from "../../lib/errors";
import { recordAuditLog } from "../audit/audit-service";

export interface OnboardingInput {
  externalAuthId: string;
  email: string;
  username: string;
  cpf: string;
  name: string;
}

const UNIQUE_FIELD_BY_COLUMN: Record<string, string> = {
  email: "email",
  username: "username",
  cpfHash: "cpf",
  externalAuthId: "externalAuthId",
};

export async function completeOnboarding(input: OnboardingInput) {
  const cpf = normalizeCpf(input.cpf);
  if (!isValidCpf(cpf)) {
    throw new ValidationError("invalid_cpf", "CPF inválido");
  }
  const cpfHash = hashCpf(cpf);

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: input.email }, { username: input.username }, { cpfHash }] },
  });
  if (existing) {
    const field =
      existing.email === input.email ? "email" : existing.username === input.username ? "username" : "cpf";
    throw new ConflictError(field, `${field} já cadastrado`);
  }

  let user;
  try {
    user = await prisma.user.create({
      data: {
        externalAuthId: input.externalAuthId,
        email: input.email,
        username: input.username,
        name: input.name,
        cpfHash,
      },
    });
  } catch (error) {
    throw mapUniqueConstraintError(error);
  }

  await recordAuditLog({
    actorId: user.id,
    action: "user.create",
    entityType: "User",
    entityId: user.id,
    metadata: { username: user.username },
  });

  return user;
}

export async function getUserByExternalAuthId(externalAuthId: string) {
  return prisma.user.findUnique({ where: { externalAuthId } });
}

function mapUniqueConstraintError(error: unknown): Error {
  if (typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002") {
    const target = (error as { meta?: { target?: string[] } }).meta?.target ?? [];
    const column = target[0] ?? "email";
    const field = UNIQUE_FIELD_BY_COLUMN[column] ?? column;
    return new ConflictError(field, `${field} já cadastrado`);
  }
  return error instanceof Error ? error : new Error(String(error));
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 5 new tests passing (24 total).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/users/user-service.ts apps/server/src/modules/users/user-service.test.ts
git commit -m "feat: add user onboarding service with uniqueness and CPF validation"
```

---

## Task 8: User + role guards

**Files:**
- Modify: `apps/server/src/types/fastify.d.ts` (add `currentUser`)
- Create: `apps/server/src/plugins/require-user.ts`
- Test: `apps/server/src/plugins/require-user.test.ts`

**Interfaces:**
- Consumes: `requireSession` (Task 6), `getUserByExternalAuthId` (Task 7), `ForbiddenError` (Task 3).
- Produces: `requireUser(request: FastifyRequest, reply: FastifyReply): Promise<void>` (sets `request.currentUser`), `requireRole(...roles: Array<"user" | "moderator" | "admin">): (request: FastifyRequest, reply: FastifyReply) => Promise<void>` — used by Task 9 and by future moderation routes.

- [ ] **Step 1: Extend the Fastify type augmentation**

Edit `apps/server/src/types/fastify.d.ts`:

```ts
import type { User } from "@Lost-Pets-v2/db";
import "fastify";

declare module "fastify" {
  interface FastifyRequest {
    externalAuthId?: string;
    currentUser?: User;
  }
}
```

- [ ] **Step 2: Write the failing test**

Create `apps/server/src/plugins/require-user.test.ts`:

```ts
vi.mock("@clerk/fastify", () => ({
  getAuth: vi.fn(),
}));

import { randomUUID } from "node:crypto";

import { getAuth } from "@clerk/fastify";
import prisma from "@Lost-Pets-v2/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ForbiddenError } from "../lib/errors";
import { requireRole, requireUser } from "./require-user";

describe("requireUser / requireRole", () => {
  const createdUserIds: string[] = [];

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    createdUserIds.length = 0;
  });

  async function createTestUser(overrides: { role?: "user" | "moderator" | "admin"; status?: "active" | "suspended" | "banned" } = {}) {
    const suffix = randomUUID();
    const user = await prisma.user.create({
      data: {
        externalAuthId: `ext_${suffix}`,
        email: `role-${suffix}@example.com`,
        username: `role_${suffix}`,
        name: "Role Test",
        cpfHash: `hash_${suffix}`,
        role: overrides.role ?? "user",
        status: overrides.status ?? "active",
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  it("attaches the local user when the session and profile are valid", async () => {
    const user = await createTestUser();
    vi.mocked(getAuth).mockReturnValue({ userId: user.externalAuthId } as never);
    const request = {} as FastifyRequest;

    await requireUser(request, {} as FastifyReply);

    expect(request.currentUser?.id).toBe(user.id);
  });

  it("rejects when the local profile does not exist yet", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: `ext_${randomUUID()}` } as never);
    const request = {} as FastifyRequest;

    await expect(requireUser(request, {} as FastifyReply)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when the account is banned", async () => {
    const user = await createTestUser({ status: "banned" });
    vi.mocked(getAuth).mockReturnValue({ userId: user.externalAuthId } as never);
    const request = {} as FastifyRequest;

    await expect(requireUser(request, {} as FastifyReply)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("requireRole allows a matching role", async () => {
    const moderator = await createTestUser({ role: "moderator" });
    vi.mocked(getAuth).mockReturnValue({ userId: moderator.externalAuthId } as never);
    const request = {} as FastifyRequest;

    await expect(requireRole("moderator", "admin")(request, {} as FastifyReply)).resolves.not.toThrow();
  });

  it("requireRole rejects a non-matching role", async () => {
    const user = await createTestUser({ role: "user" });
    vi.mocked(getAuth).mockReturnValue({ userId: user.externalAuthId } as never);
    const request = {} as FastifyRequest;

    await expect(requireRole("moderator", "admin")(request, {} as FastifyReply)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
```

- [ ] **Step 3: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './require-user'`.

- [ ] **Step 4: Implement the user and role guards**

Create `apps/server/src/plugins/require-user.ts`:

```ts
import type { FastifyReply, FastifyRequest } from "fastify";

import { ForbiddenError } from "../lib/errors";
import { getUserByExternalAuthId } from "../modules/users/user-service";
import { requireSession } from "./require-session";

export async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireSession(request, reply);

  const user = await getUserByExternalAuthId(request.externalAuthId as string);
  if (!user) {
    throw new ForbiddenError("Cadastro incompleto");
  }
  if (user.status !== "active") {
    throw new ForbiddenError("Conta suspensa ou banida");
  }
  request.currentUser = user;
}

export function requireRole(...roles: Array<"user" | "moderator" | "admin">) {
  return async function requireRoleHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    await requireUser(request, reply);

    if (!roles.includes(request.currentUser?.role as "user" | "moderator" | "admin")) {
      throw new ForbiddenError("Permissão insuficiente para esta ação");
    }
  };
}
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 5 new tests passing (29 total).

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/types/fastify.d.ts apps/server/src/plugins/require-user.ts apps/server/src/plugins/require-user.test.ts
git commit -m "feat: add user and role guards on top of the session guard"
```

---

## Task 9: User routes

**Files:**
- Create: `apps/server/src/modules/users/user-routes.ts`
- Test: `apps/server/src/modules/users/user-routes.test.ts`

**Interfaces:**
- Consumes: `requireSession` (Task 6), `requireUser` (Task 8), `completeOnboarding` (Task 7), `registerErrorHandler` (Task 3).
- Produces: `userRoutes(fastify: FastifyInstance): Promise<void>` (Fastify plugin registering `POST /users/onboarding` and `GET /users/me`) — used by Task 10 (`app.ts`).

- [ ] **Step 1: Write the failing test**

Create `apps/server/src/modules/users/user-routes.test.ts`:

```ts
vi.mock("@clerk/fastify", () => ({
  getAuth: vi.fn(),
}));

import { randomUUID } from "node:crypto";

import { getAuth } from "@clerk/fastify";
import prisma from "@Lost-Pets-v2/db";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerErrorHandler } from "../../plugins/error-handler";
import { userRoutes } from "./user-routes";

function buildTestApp() {
  const app = Fastify();
  registerErrorHandler(app);
  app.register(userRoutes);
  return app;
}

describe("user routes", () => {
  const createdUserIds: string[] = [];

  afterEach(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    createdUserIds.length = 0;
  });

  it("completes onboarding and returns the created user", async () => {
    const externalAuthId = `ext_${randomUUID()}`;
    vi.mocked(getAuth).mockReturnValue({ userId: externalAuthId } as never);
    const suffix = randomUUID();

    const res = await buildTestApp().inject({
      method: "POST",
      url: "/users/onboarding",
      payload: {
        email: `route-${suffix}@example.com`,
        username: `route_${suffix}`,
        cpf: "111.444.777-35",
        name: "Route Test",
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    createdUserIds.push(body.id);
    expect(body.username).toBe(`route_${suffix}`);
    expect(body.cpfHash).not.toBe("11144477735");
  });

  it("rejects onboarding without a session", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: null } as never);

    const res = await buildTestApp().inject({
      method: "POST",
      url: "/users/onboarding",
      payload: { email: "x@example.com", username: "xx_user", cpf: "11144477735", name: "X" },
    });

    expect(res.statusCode).toBe(401);
  });

  it("returns the current user on /users/me", async () => {
    const externalAuthId = `ext_${randomUUID()}`;
    vi.mocked(getAuth).mockReturnValue({ userId: externalAuthId } as never);
    const app = buildTestApp();
    const suffix = randomUUID();

    const created = await app.inject({
      method: "POST",
      url: "/users/onboarding",
      payload: {
        email: `me-${suffix}@example.com`,
        username: `me_${suffix}`,
        cpf: "111.444.777-35",
        name: "Me Test",
      },
    });
    createdUserIds.push(created.json().id);

    const res = await app.inject({ method: "GET", url: "/users/me" });
    expect(res.statusCode).toBe(200);
    expect(res.json().username).toBe(`me_${suffix}`);
  });

  it("rejects a duplicate email with 409", async () => {
    const suffix = randomUUID();
    const email = `dup-route-${suffix}@example.com`;

    vi.mocked(getAuth).mockReturnValue({ userId: `ext_a_${suffix}` } as never);
    const first = await buildTestApp().inject({
      method: "POST",
      url: "/users/onboarding",
      payload: { email, username: `dup_a_${suffix}`, cpf: "111.444.777-35", name: "Dup A" },
    });
    createdUserIds.push(first.json().id);

    vi.mocked(getAuth).mockReturnValue({ userId: `ext_b_${suffix}` } as never);
    const second = await buildTestApp().inject({
      method: "POST",
      url: "/users/onboarding",
      payload: { email, username: `dup_b_${suffix}`, cpf: "529.982.247-25", name: "Dup B" },
    });

    expect(second.statusCode).toBe(409);
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './user-routes'`.

- [ ] **Step 3: Implement the user routes**

Create `apps/server/src/modules/users/user-routes.ts`:

```ts
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { requireSession } from "../../plugins/require-session";
import { requireUser } from "../../plugins/require-user";
import { completeOnboarding } from "./user-service";

const OnboardingBodySchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(32),
  cpf: z.string().min(11),
  name: z.string().min(1),
});

export async function userRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post("/users/onboarding", { preHandler: requireSession }, async (request, reply) => {
    const body = OnboardingBodySchema.parse(request.body);
    const user = await completeOnboarding({
      externalAuthId: request.externalAuthId as string,
      ...body,
    });
    reply.code(201).send(user);
  });

  fastify.get("/users/me", { preHandler: requireUser }, async (request, reply) => {
    reply.send(request.currentUser);
  });
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 4 new tests passing (33 total).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/users/user-routes.ts apps/server/src/modules/users/user-routes.test.ts
git commit -m "feat: add onboarding and current-user routes"
```

---

## Task 10: Wire the app together

**Files:**
- Create: `apps/server/src/app.ts`
- Modify: `apps/server/src/index.ts`
- Test: `apps/server/src/app.test.ts`

**Interfaces:**
- Consumes: `registerErrorHandler` (Task 3), `userRoutes` (Task 9).
- Produces: `buildApp(): FastifyInstance` — the app entry point; nothing later in this plan consumes it, but every future plan (posts, messaging, moderation) registers its routes here.

- [ ] **Step 1: Write the failing test**

Create `apps/server/src/app.test.ts`:

```ts
vi.mock("@clerk/fastify", () => ({
  clerkPlugin: async () => {},
  getAuth: vi.fn(),
}));

import { randomUUID } from "node:crypto";

import { getAuth } from "@clerk/fastify";
import prisma from "@Lost-Pets-v2/db";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app";

describe("buildApp end-to-end", () => {
  const createdUserIds: string[] = [];

  afterEach(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    createdUserIds.length = 0;
  });

  it("responds OK on the root route", async () => {
    const res = await buildApp().inject({ method: "GET", url: "/" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("OK");
  });

  it("completes onboarding then returns the profile via /users/me", async () => {
    const externalAuthId = `ext_${randomUUID()}`;
    vi.mocked(getAuth).mockReturnValue({ userId: externalAuthId } as never);
    const app = buildApp();
    const suffix = randomUUID();

    const onboarding = await app.inject({
      method: "POST",
      url: "/users/onboarding",
      payload: {
        email: `e2e-${suffix}@example.com`,
        username: `e2e_${suffix}`,
        cpf: "111.444.777-35",
        name: "E2E Test",
      },
    });
    expect(onboarding.statusCode).toBe(201);
    createdUserIds.push(onboarding.json().id);

    const me = await app.inject({ method: "GET", url: "/users/me" });
    expect(me.statusCode).toBe(200);
    expect(me.json().username).toBe(`e2e_${suffix}`);
  });

  it("rejects unauthenticated access to /users/me", async () => {
    vi.mocked(getAuth).mockReturnValue({ userId: null } as never);
    const res = await buildApp().inject({ method: "GET", url: "/users/me" });
    expect(res.statusCode).toBe(401);
  });
});
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npm run test -w apps/server`
Expected: FAIL — `Cannot find module './app'`.

- [ ] **Step 3: Extract buildApp and simplify index.ts**

Create `apps/server/src/app.ts`:

```ts
import { clerkPlugin } from "@clerk/fastify";
import fastifyCors from "@fastify/cors";
import { env } from "@Lost-Pets-v2/env/server";
import Fastify from "fastify";

import { userRoutes } from "./modules/users/user-routes";
import { registerErrorHandler } from "./plugins/error-handler";

export function buildApp() {
  const fastify = Fastify({ logger: true });

  registerErrorHandler(fastify);

  fastify.register(fastifyCors, {
    origin: env.CORS_ORIGIN,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    credentials: true,
    maxAge: 86400,
  });

  fastify.register(clerkPlugin, {
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    secretKey: env.CLERK_SECRET_KEY,
  });

  fastify.get("/", async () => "OK");

  fastify.register(userRoutes);

  return fastify;
}
```

Replace the full contents of `apps/server/src/index.ts` with:

```ts
import { buildApp } from "./app";

const fastify = buildApp();

fastify.listen({ port: 3000, host: "0.0.0.0" }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  console.log("Server running on port 3000");
});
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npm run test -w apps/server`
Expected: PASS — 3 new tests passing (36 total).

- [ ] **Step 5: Verify the whole suite and type-check**

Run: `npm run test -w apps/server`
Expected: PASS — all 36 tests passing, 0 failures.

Run: `npm run check-types -w apps/server`
Expected: no TypeScript errors.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/app.ts apps/server/src/index.ts apps/server/src/app.test.ts
git commit -m "feat: wire error handler and user routes into the Fastify app"
```

---

## Self-Review Notes

- **Spec coverage:** Cadastro/onboarding com CPF hash + unicidade → Tasks 1, 2, 4, 7, 9. Papéis (user/moderator/admin) → Tasks 4, 8. Auditoria append-only → Tasks 4, 5, 7. Guarda de sessão para "toda rota exige sessão válida" → Tasks 6, 8, 9, 10. Web onboarding UI and all other domains (posts, search, messaging, moderation) are explicitly out of scope for this plan, as scoped during brainstorming.
- **Placeholder scan:** none found — every step has complete, runnable code.
- **Type consistency:** `completeOnboarding`, `getUserByExternalAuthId`, `recordAuditLog`, `requireSession`, `requireUser`, `requireRole`, `registerErrorHandler`, `hashCpf`, `normalizeCpf`, `isValidCpf`, and the error classes are spelled identically everywhere they're produced and consumed across tasks.
