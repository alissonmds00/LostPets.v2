import type { IdentityDto } from "./identity.dto";

// Trivial by design: requireIdentity (infra/auth.ts) already resolved and validated the identity
// before the route handler runs. This usecase exists to keep every route going through the
// route → usecase → service layering, not to re-fetch what the guard already loaded.
export function getCurrentIdentityUsecase(identity: IdentityDto): IdentityDto {
  return identity;
}
