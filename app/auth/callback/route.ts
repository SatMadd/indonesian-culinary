import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { getSiteUrl, sanitizeNextPath } from '@/lib/site-url';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const safeNext = sanitizeNextPath(searchParams.get('next'), '/');
  const oauthError = searchParams.get('error') || searchParams.get('error_description');

  const origin = getSiteUrl(request.headers) || request.nextUrl.origin;

  if (oauthError) {
    return NextResponse.redirect(new URL('/login?error=auth_callback_failed', origin));
  }

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  let verified = false;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    verified = !error;
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    verified = !error;
  }

  if (!verified) {
    return NextResponse.redirect(new URL('/login?error=auth_callback_failed', origin));
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();

    if (!existingProfile) {
      const displayName =
        (typeof user.user_metadata?.display_name === 'string' && user.user_metadata.display_name.trim()) ||
        user.email?.split('@')[0] ||
        'Pengguna Enaknyo';
      await supabase.from('profiles').insert({
        id: user.id,
        display_name: displayName,
        role: 'customer',
      });
    }
  }

  return NextResponse.redirect(new URL(safeNext, origin));
}
