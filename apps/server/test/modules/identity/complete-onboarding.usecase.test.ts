import { describe, expect, it } from "vitest";
import { mock } from "vitest-mock-extended";

import type { AuditLogService } from "../../../src/infra/audit/audit-log.service";
import { completeOnboardingUsecase } from "../../../src/modules/identity/complete-onboarding.usecase";
import type { IdentityService } from "../../../src/modules/identity/identity.service";

describe("completeOnboardingUsecase", () => {
  it("completes onboarding and records an audit log entry for the created identity", async () => {
    const identityServiceMock = mock<IdentityService>();
    const createdAt = new Date();
    identityServiceMock.completeOnboarding.mockResolvedValue({
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: "USER",
      status: "ACTIVE",
      createdAt,
    } as never);
    const auditLogServiceMock = mock<AuditLogService>();

    const result = await completeOnboardingUsecase(
      { externalAuthId: "ext_1", email: "ana@example.com", username: "ana", cpf: "11144477735", name: "Ana" },
      { identityService: identityServiceMock, auditLogService: auditLogServiceMock },
    );

    expect(result.id).toBe("identity_1");
    expect(auditLogServiceMock.record).toHaveBeenCalledWith({
      actorId: "identity_1",
      action: "identity.create",
      entityType: "Identity",
      entityId: "identity_1",
      metadata: { username: "ana" },
    });
  });
});
