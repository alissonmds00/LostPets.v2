import { createHmac } from "node:crypto";

export function hashCpf(cpf: string, secret: string): string {
  return createHmac("sha256", secret).update(cpf).digest("hex");
}
