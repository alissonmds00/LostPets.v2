import type { AuditLogRepository } from "./audit-log.repository";
import type { AuditLogDto, RecordAuditLogDto } from "./audit-log.dto";

export class AuditLogService {
  constructor(private readonly repository: AuditLogRepository) {}

  async record(dto: RecordAuditLogDto): Promise<AuditLogDto> {
    return this.repository.create(dto);
  }
}
