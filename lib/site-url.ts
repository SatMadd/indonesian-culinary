export function normalizeSiteUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const hasProtocol = /^https?:\/\//i.test(trimmed);
  const withProtocol = hasProtocol
    ? trimmed
    : /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  return withProtocol.replace(/\/+$/, '');
}

export function getSiteUrl(requestHeaders?: Pick<Headers, 'get'>): string {
  const envUrl = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
  if (envUrl) return envUrl;

  if (typeof window !== 'undefined' && window.location?.origin) {
    return normalizeSiteUrl(window.location.origin);
  }

  if (requestHeaders) {
    const rawHost =
      requestHeaders.get('x-forwarded-host')?.split(',')[0]?.trim() ||
      requestHeaders.get('host')?.split(',')[0]?.trim() ||
      '';

    if (rawHost) {
      const rawProto = requestHeaders.get('x-forwarded-proto')?.split(',')[0]?.trim();
      const proto =
        rawProto ||
        (/^(localhost|127\.0\.0\.1)(:|$)/i.test(rawHost) ? 'http' : 'https');
      return normalizeSiteUrl(`${proto}://${rawHost}`);
    }
  }

  return '';
}

export function sanitizeNextPath(nextPath?: string | null, fallback = '/'): string {
  const candidate = (nextPath || '').trim();
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) {
    return fallback;
  }
  return candidate;
}

export function getAuthCallbackUrl(
  nextPath = '/',
  requestHeaders?: Pick<Headers, 'get'>,
): string | undefined {
  const siteUrl = getSiteUrl(requestHeaders);
  if (!siteUrl) return undefined;

  const safeNext = sanitizeNextPath(nextPath, '/');
  const url = new URL('/auth/callback', siteUrl);
  if (safeNext !== '/') {
    url.searchParams.set('next', safeNext);
  }
  return url.toString();
}
