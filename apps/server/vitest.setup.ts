// Populates the env vars the Zod-validated `env` singleton (@Lost-Pets-v2/env/server) requires at
// import time. No automated test connects to a real database — PrismaClient's constructor doesn't
// connect eagerly, and every repository test mocks it — this only satisfies env validation.
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
process.env.CLERK_SECRET_KEY ??= "test_clerk_secret_key";
process.env.CLERK_PUBLISHABLE_KEY ??= "test_clerk_publishable_key";
process.env.CORS_ORIGIN ??= "http://localhost:3001";
process.env.CPF_HASH_SECRET ??= "test-cpf-hash-secret-value";
process.env.NODE_ENV ??= "test";

// vitest-mock-extended's mock() proxy auto-vivifies a function for ANY accessed property name,
// including "getter"/"setter". Fastify's app.decorate(name, value) special-cases any value whose
// .getter/.setter are functions, treating it as an accessor descriptor instead of a plain value —
// so decorating with a raw mock (e.g. app.decorate("identityService", mock<IdentityService>()))
// silently reads back as undefined. Widen the library's default ignore-list (which already excludes
// "then" to avoid mocks being mistaken for thenables) to also exclude "getter"/"setter".
import { VitestMockExtended } from "vitest-mock-extended";

VitestMockExtended.configure({ ignoreProps: ["then", "getter", "setter"] });
