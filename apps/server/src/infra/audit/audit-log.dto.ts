import type { z } from "zod";

import type { auditLogResponseSchema, recordAuditLogSchema } from "./audit-log.schema";

export type RecordAuditLogDto = z.infer<typeof recordAuditLogSchema>;
export type AuditLogDto = z.infer<typeof auditLogResponseSchema>;
