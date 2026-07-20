import type { PrismaClient } from "@Lost-Pets-v2/db";

import type { AuditLogDto, RecordAuditLogDto } from "./audit-log.dto";

export class AuditLogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(dto: RecordAuditLogDto): Promise<AuditLogDto> {
    return this.prisma.auditLog.create({
      data: {
        actorId: dto.actorId,
        action: dto.action,
        entityType: dto.entityType,
        entityId: dto.entityId,
        metadata: dto.metadata,
      },
    });
  }
}
