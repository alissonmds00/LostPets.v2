import { clerkPlugin } from "@clerk/fastify";
import fastifyCors from "@fastify/cors";
import fastifySwagger from "@fastify/swagger";
import fastifySwaggerUi from "@fastify/swagger-ui";
import type { Env } from "@Lost-Pets-v2/env/server";
import Fastify from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

import { AuditLogRepository } from "./infra/audit/audit-log.repository";
import { AuditLogService } from "./infra/audit/audit-log.service";
import { prisma } from "./infra/db/prisma";
import { formatErrorResponse } from "./infra/exception-handler";
import { buildLoggerOptions, genRequestId } from "./infra/logging";
import { IdentityRepository } from "./modules/identity/identity.repository";
import { identityPlugin } from "./modules/identity/identity.routes";
import { IdentityService } from "./modules/identity/identity.service";

declare module "fastify" {
  interface FastifyInstance {
    prisma: typeof prisma;
    identityRepository: IdentityRepository;
    identityService: IdentityService;
    auditLogRepository: AuditLogRepository;
    auditLogService: AuditLogService;
  }
}

export interface BuildAppOverrides {
  identityService?: IdentityService;
  auditLogService?: AuditLogService;
}

export function buildApp(env: Env, overrides: BuildAppOverrides = {}) {
  const app = Fastify({
    logger: buildLoggerOptions(env),
    genReqId: genRequestId,
  });

  app.setErrorHandler(formatErrorResponse);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate("prisma", prisma);
  app.addHook("onClose", async (instance) => {
    await instance.prisma.$disconnect();
  });

  const identityRepository = new IdentityRepository(prisma);
  app.decorate("identityRepository", identityRepository);
  app.decorate("identityService", overrides.identityService ?? new IdentityService(identityRepository, env.CPF_HASH_SECRET));

  const auditLogRepository = new AuditLogRepository(prisma);
  app.decorate("auditLogRepository", auditLogRepository);
  app.decorate("auditLogService", overrides.auditLogService ?? new AuditLogService(auditLogRepository));

  app.register(fastifyCors, {
    origin: env.CORS_ORIGIN,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    credentials: true,
    maxAge: 86400,
  });

  app.register(clerkPlugin, {
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    secretKey: env.CLERK_SECRET_KEY,
  });

  if (env.NODE_ENV !== "production") {
    app.register(fastifySwagger, {
      transform: jsonSchemaTransform,
      openapi: { info: { title: "Lost Pets API", version: "1.0.0" } },
    });
    app.register(fastifySwaggerUi, { routePrefix: "/docs" });
  }

  app.get("/", async () => "OK");

  app.register(identityPlugin);

  return app;
}
