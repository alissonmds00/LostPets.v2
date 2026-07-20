// Populates the env vars the Zod-validated `env` singleton (@Lost-Pets-v2/env/server) requires at
// import time. No automated test connects to a real database — PrismaClient's constructor doesn't
// connect eagerly, and every repository test mocks it — this only satisfies env validation.
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
process.env.CLERK_SECRET_KEY ??= "test_clerk_secret_key";
process.env.CLERK_PUBLISHABLE_KEY ??= "test_clerk_publishable_key";
process.env.CORS_ORIGIN ??= "http://localhost:3001";
process.env.CPF_HASH_SECRET ??= "test-cpf-hash-secret-value";
process.env.NODE_ENV ??= "test";
