import "dotenv/config";

import { env } from "@Lost-Pets-v2/env/server";

import { hashCpf } from "../src/infra/crypto/hash-cpf";
import { prisma } from "../src/infra/db/prisma";
import { isValidCpf, normalizeCpf } from "../src/modules/identity/cpf";
import { IdentityRepository } from "../src/modules/identity/identity.repository";

function requireEnvVar(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return value;
}

async function main(): Promise<void> {
  // ADMIN_EXTERNAL_AUTH_ID must be the Clerk user id (e.g. "user_...") of an account that has
  // already signed up through Clerk — this script does not create Clerk sessions, only the local
  // Identity profile layered on top of one.
  const externalAuthId = requireEnvVar("ADMIN_EXTERNAL_AUTH_ID");
  const email = requireEnvVar("ADMIN_EMAIL");
  const username = requireEnvVar("ADMIN_USERNAME");
  const name = requireEnvVar("ADMIN_NAME");
  const rawCpf = requireEnvVar("ADMIN_CPF");

  if (!isValidCpf(rawCpf)) {
    throw new Error("ADMIN_CPF inválido");
  }

  const cpfHash = hashCpf(normalizeCpf(rawCpf), env.CPF_HASH_SECRET);
  const repository = new IdentityRepository(prisma);

  const admin = await repository.upsertAdmin({ externalAuthId, email, username, name, cpfHash });

  console.log(`Identidade ${admin.username} (${admin.id}) provisionada como ADMIN.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
