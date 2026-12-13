'use server';

import { headers } from 'next/headers';
import { checkRateLimit } from '@/lib/rate-limit';

export async function checkAuthRateLimitAction(actionName: 'login' | 'register') {
  const hdrs = await headers();
  const forwarded = hdrs.get('x-forwarded-for') || 'local';
  const ip = forwarded.split(',')[0].trim();

  const res = checkRateLimit(`auth:${actionName}:${ip}`, 15, 60_000);
  if (!res.allowed) {
    return {
      allowed: false,
      error: `Terlalu banyak percobaan ${actionName}. Silakan coba lagi dalam ${res.retryAfterSec} detik.`,
    };
  }
  return { allowed: true };
}
