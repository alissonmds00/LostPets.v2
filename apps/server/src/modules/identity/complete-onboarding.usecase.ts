import type { AuditLogService } from "../../infra/audit/audit-log.service";
import type { CompleteOnboardingDto, IdentityDto } from "./identity.dto";
import type { IdentityService } from "./identity.service";

export interface CompleteOnboardingUsecaseDeps {
  identityService: IdentityService;
  auditLogService: AuditLogService;
}

export async function completeOnboardingUsecase(
  input: CompleteOnboardingDto & { externalAuthId: string; email: string },
  deps: CompleteOnboardingUsecaseDeps,
): Promise<IdentityDto> {
  const identity = await deps.identityService.completeOnboarding(input);

  await deps.auditLogService.record({
    actorId: identity.id,
    action: "identity.create",
    entityType: "Identity",
    entityId: identity.id,
    metadata: { username: identity.username },
  });

  return identity;
}
