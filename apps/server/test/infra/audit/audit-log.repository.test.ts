import type { PrismaClient } from "@Lost-Pets-v2/db";
import { describe, expect, it } from "vitest";
import { mockDeep } from "vitest-mock-extended";

import { AuditLogRepository } from "../../../src/infra/audit/audit-log.repository";

describe("AuditLogRepository", () => {
  it("creates an audit log entry via prisma", async () => {
    const prismaMock = mockDeep<PrismaClient>();
    const createdAt = new Date();
    prismaMock.auditLog.create.mockResolvedValue({
      id: "log_1",
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: { username: "ana" },
      createdAt,
    });

    const repository = new AuditLogRepository(prismaMock);
    const result = await repository.create({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: { username: "ana" },
    });

    expect(result.id).toBe("log_1");
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: "identity_1",
        action: "identity.create",
        entityType: "Identity",
        entityId: "identity_1",
        metadata: { username: "ana" },
      },
    });
  });
});
