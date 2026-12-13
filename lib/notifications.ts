import { createAdminClient } from '@/utils/supabase/admin';

interface NotificationPayload {
  userId: string;
  title: string;
  message: string;
  type?: 'info' | 'success' | 'warning' | 'error';
  link?: string | null;
}

export async function createNotification(payload: NotificationPayload): Promise<void> {
  const admin = createAdminClient();
  if (!admin) return;

  const { error } = await admin.from('notifications').insert([
    {
      user_id: payload.userId,
      title: payload.title,
      message: payload.message,
      type: payload.type ?? 'info',
      link: payload.link ?? null,
    },
  ]);

  if (error) {
    console.error('[notifications] Insert failed:', error.message);
  }
}

export async function notifyAdmins(
  title: string,
  message: string,
  link: string | null = '/admin',
): Promise<void> {
  const admin = createAdminClient();
  if (!admin) return;

  const { data: admins } = await admin.from('profiles').select('id').eq('role', 'admin');
  if (!admins || admins.length === 0) return;

  await admin.from('notifications').insert(
    admins.map((a: { id: string }) => ({
      user_id: a.id,
      title,
      message,
      type: 'info',
      link,
    })),
  );
}
