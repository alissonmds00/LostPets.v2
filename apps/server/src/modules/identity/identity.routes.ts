import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";

import { getVerifiedEmail, requireAuth, requireIdentity } from "../../infra/auth";
import { completeOnboardingUsecase } from "./complete-onboarding.usecase";
import { getCurrentIdentityUsecase } from "./get-current-identity.usecase";
import { completeOnboardingBodySchema, identityResponseSchema } from "./identity.schema";

export async function identityPlugin(app: FastifyInstance): Promise<void> {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.post(
    "/identity/onboarding",
    {
      preHandler: requireAuth,
      schema: {
        summary: "Completa o cadastro local do usuário autenticado",
        description:
          "Cria o perfil local (CPF hasheado, username) vinculado à sessão já autenticada. O e-mail do perfil é obtido da conta Clerk autenticada, não do corpo da requisição.",
        tags: ["identity"],
        body: completeOnboardingBodySchema,
        response: { 201: identityResponseSchema },
      },
    },
    async (request, reply) => {
      const email = await getVerifiedEmail(request.externalAuthId as string);
      const identity = await completeOnboardingUsecase(
        { ...request.body, externalAuthId: request.externalAuthId as string, email },
        { identityService: app.identityService, auditLogService: app.auditLogService },
      );
      reply.code(201).send(identity);
    },
  );

  server.get(
    "/identity/me",
    {
      preHandler: requireIdentity,
      schema: {
        summary: "Retorna o perfil do usuário autenticado",
        tags: ["identity"],
        response: { 200: identityResponseSchema },
      },
    },
    async (request, reply) => {
      const identity = getCurrentIdentityUsecase(request.currentIdentity!);
      reply.send(identity);
    },
  );
}
