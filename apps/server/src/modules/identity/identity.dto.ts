import type { z } from "zod";

import type { completeOnboardingBodySchema, createIdentitySchema, identityResponseSchema } from "./identity.schema";

export type CompleteOnboardingDto = z.infer<typeof completeOnboardingBodySchema>;
export type CreateIdentityDto = z.infer<typeof createIdentitySchema>;
export type IdentityDto = z.infer<typeof identityResponseSchema>;
