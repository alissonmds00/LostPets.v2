import { clerkClient, getAuth } from "@clerk/fastify";
import type { FastifyReply, FastifyRequest } from "fastify";

import type { IdentityDto } from "../modules/identity/identity.dto";
import { Role } from "../shared/enums/role.enum";
import { ForbiddenError, UnauthorizedError } from "./errors";

declare module "fastify" {
  interface FastifyRequest {
    externalAuthId?: string;
    currentIdentity?: IdentityDto;
  }
}

export async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const { userId } = getAuth(request);
  if (!userId) {
    throw new UnauthorizedError();
  }
  request.externalAuthId = userId;
}

export async function getVerifiedEmail(externalAuthId: string): Promise<string> {
  const clerkUser = await clerkClient.users.getUser(externalAuthId);
  const email = clerkUser.primaryEmailAddress?.emailAddress;
  if (!email) {
    throw new ForbiddenError("Conta não possui e-mail verificado");
  }
  return email;
}

export async function requireIdentity(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireAuth(request, reply);

  const identity = await request.server.identityService.getByExternalAuthId(request.externalAuthId as string);
  if (!identity) {
    throw new ForbiddenError("Cadastro incompleto");
  }
  if (identity.status !== "ACTIVE") {
    throw new ForbiddenError("Conta suspensa ou banida");
  }
  request.currentIdentity = identity;
}

export function requireRole(...roles: Role[]) {
  return async function requireRoleHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    await requireIdentity(request, reply);

    if (!roles.includes(request.currentIdentity?.role as Role)) {
      throw new ForbiddenError("Permissão insuficiente para esta ação");
    }
  };
}
