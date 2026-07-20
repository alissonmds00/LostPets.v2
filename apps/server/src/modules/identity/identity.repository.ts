import type { PrismaClient } from "@Lost-Pets-v2/db";

import { ConflictError } from "../../infra/errors";
import { Role } from "../../shared/enums/role.enum";
import type { CreateIdentityDto, IdentityDto } from "./identity.dto";
import { IdentityStatus } from "./identity-status.enum";

function isUniqueConstraintViolation(error: unknown): error is { code: "P2002"; meta?: { target?: string[] } } {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";
}

const UNIQUE_FIELD_LABELS: Record<string, string> = {
  email: "E-mail",
  username: "Nome de usuário",
  cpfHash: "CPF",
};

function uniqueFieldLabel(error: { meta?: { target?: string[] } }): string {
  const field = error.meta?.target?.[0];
  return (field && UNIQUE_FIELD_LABELS[field]) ?? "Dado";
}

export class IdentityRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByExternalAuthId(externalAuthId: string): Promise<IdentityDto | null> {
    return this.prisma.identity.findUnique({ where: { externalAuthId } });
  }

  async create(dto: CreateIdentityDto): Promise<IdentityDto> {
    try {
      return await this.prisma.identity.create({
        data: {
          externalAuthId: dto.externalAuthId,
          email: dto.email,
          username: dto.username,
          name: dto.name,
          cpfHash: dto.cpfHash,
        },
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new ConflictError(`${uniqueFieldLabel(error)} já cadastrado`);
      }
      throw error;
    }
  }

  // Used only by the admin-provisioning script (Task 15) — outside the normal app flow, so it bypasses
  // the default USER role and is idempotent (safe to re-run against an identity that already exists).
  async upsertAdmin(dto: CreateIdentityDto): Promise<IdentityDto> {
    try {
      return await this.prisma.identity.upsert({
        where: { externalAuthId: dto.externalAuthId },
        create: {
          externalAuthId: dto.externalAuthId,
          email: dto.email,
          username: dto.username,
          name: dto.name,
          cpfHash: dto.cpfHash,
          role: Role.ADMIN,
          status: IdentityStatus.ACTIVE,
        },
        update: {
          role: Role.ADMIN,
          status: IdentityStatus.ACTIVE,
        },
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new ConflictError(`${uniqueFieldLabel(error)} já cadastrado por outra identidade`);
      }
      throw error;
    }
  }
}
