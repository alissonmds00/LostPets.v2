vi.mock("@clerk/fastify", () => ({
  clerkPlugin: async () => {},
  getAuth: vi.fn(),
  clerkClient: { users: { getUser: vi.fn() } },
}));

import { clerkClient, getAuth } from "@clerk/fastify";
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
    vi.mocked(clerkClient.users.getUser).mockResolvedValue({
      primaryEmailAddress: { emailAddress: "ana@example.com" },
    } as never);

    const app = buildApp(testEnv, { identityService: identityServiceMock, auditLogService: auditLogServiceMock });

    const res = await app.inject({
      method: "POST",
      url: "/identity/onboarding",
      payload: { username: "ana", cpf: "111.444.777-35", name: "Ana" },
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
