import { randomUUID } from "node:crypto";

import type { Env } from "@Lost-Pets-v2/env/server";
import type { FastifyServerOptions } from "fastify";

const requestLogSerializers = {
  req(request: { method: string; url: string }) {
    return { method: request.method, url: request.url };
  },
  res(reply: { statusCode: number }) {
    return { statusCode: reply.statusCode };
  },
};

export function buildLoggerOptions(env: Env): FastifyServerOptions["logger"] {
  return {
    level: env.NODE_ENV === "test" ? "silent" : "info",
    serializers: requestLogSerializers,
  };
}

export function genRequestId(req: { headers: Record<string, string | string[] | undefined> }): string {
  const existing = req.headers["x-request-id"];
  const headerValue = Array.isArray(existing) ? existing[0] : existing;
  return headerValue && headerValue.length > 0 ? headerValue : randomUUID();
}
