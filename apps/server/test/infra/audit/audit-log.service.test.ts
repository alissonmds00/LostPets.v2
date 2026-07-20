import { describe, expect, it } from "vitest";
import { mock } from "vitest-mock-extended";

import type { AuditLogRepository } from "../../../src/infra/audit/audit-log.repository";
import { AuditLogService } from "../../../src/infra/audit/audit-log.service";

describe("AuditLogService", () => {
  it("delegates recording to the repository", async () => {
    const repositoryMock = mock<AuditLogRepository>();
    const createdAt = new Date();
    repositoryMock.create.mockResolvedValue({
      id: "log_1",
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: null,
      createdAt,
    });

    const service = new AuditLogService(repositoryMock);
    const result = await service.record({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
    });

    expect(result.id).toBe("log_1");
    expect(repositoryMock.create).toHaveBeenCalledWith({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
    });
  });
});
