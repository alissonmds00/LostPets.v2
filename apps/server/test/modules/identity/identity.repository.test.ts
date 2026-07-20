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
