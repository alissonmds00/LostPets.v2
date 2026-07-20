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
