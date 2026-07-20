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
