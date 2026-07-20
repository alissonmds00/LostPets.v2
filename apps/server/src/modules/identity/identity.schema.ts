import { z } from "zod";

import { RoleSchema } from "../../shared/enums/role.enum";
import { isValidCpf, normalizeCpf } from "./cpf";
import { IdentityStatusSchema } from "./identity-status.enum";

export const completeOnboardingBodySchema = z.object({
  email: z.email().describe("E-mail único do usuário"),
  username: z.string().min(3).max(32).describe("Nome de usuário único"),
  cpf: z
    .string()
    .min(11)
    .refine((value) => isValidCpf(value), { message: "CPF inválido" })
    .transform((value) => normalizeCpf(value))
    .describe("CPF do usuário (com ou sem formatação)"),
  name: z.string().min(1).describe("Nome completo"),
});

export const createIdentitySchema = z.object({
  externalAuthId: z.string(),
  email: z.email(),
  username: z.string().min(3).max(32),
  name: z.string().min(1),
  cpfHash: z.string(),
});

export const identityResponseSchema = z.object({
  id: z.string(),
  email: z.string(),
  username: z.string(),
  name: z.string(),
  role: RoleSchema,
  status: IdentityStatusSchema,
  createdAt: z.date(),
});
