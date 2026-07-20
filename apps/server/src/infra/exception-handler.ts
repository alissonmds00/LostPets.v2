import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

import { AppError } from "./errors";

export function formatErrorResponse(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  if (error instanceof AppError) {
    reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    return;
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    reply.code(400).send({
      error: {
        code: "INVALID_BODY",
        message: error.validation.map((issue) => issue.message ?? "Campo inválido").join(", "),
      },
    });
    return;
  }

  if (error instanceof ZodError) {
    reply.code(400).send({
      error: { code: "INVALID_BODY", message: error.issues.map((issue) => issue.message).join(", ") },
    });
    return;
  }

  request.log.error(error);
  reply.code(500).send({ error: { code: "INTERNAL_ERROR", message: "Erro interno" } });
}
