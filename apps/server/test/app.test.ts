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
