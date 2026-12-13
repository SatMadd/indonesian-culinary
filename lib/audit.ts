import { createAdminClient } from '@/utils/supabase/admin';

interface AuditLogEntry {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | number;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

export async function writeAuditLog(entry: AuditLogEntry): Promise<void> {
  const admin = createAdminClient();
  if (!admin) {
    console.warn('[audit] Skipping audit log write (service role key unavailable).');
    return;
  }

  const { error } = await admin.from('audit_logs').insert([
    {
      actor_id: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entity_id: String(entry.entityId),
      before_data: entry.beforeData ?? null,
      after_data: entry.afterData ?? null,
      metadata: entry.metadata ?? null,
    },
  ]);

  if (error) {
    console.error('[audit] Failed to write audit log:', error.message);
  }
}
