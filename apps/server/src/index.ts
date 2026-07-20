import { env } from "@Lost-Pets-v2/env/server";

import { buildApp } from "./app";

const fastify = buildApp(env);

fastify.listen({ port: 3000, host: "0.0.0.0" }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  console.log("Server running on port 3000");
});
