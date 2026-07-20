import type { Env } from "@Lost-Pets-v2/env/server";

export const testEnv: Env = {
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  CLERK_SECRET_KEY: "test_clerk_secret_key",
  CLERK_PUBLISHABLE_KEY: "test_clerk_publishable_key",
  CORS_ORIGIN: "http://localhost:3001",
  NODE_ENV: "test",
  CPF_HASH_SECRET: "test-cpf-hash-secret-value",
};
