vi.mock("@clerk/fastify", () => ({
  getAuth: vi.fn(),
  clerkClient: { users: { getUser: vi.fn() } },
}));

import { clerkClient, getAuth } from "@clerk/fastify";
import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { mock } from "vitest-mock-extended";

import { getVerifiedEmail, requireAuth, requireIdentity, requireRole } from "../../src/infra/auth";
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
