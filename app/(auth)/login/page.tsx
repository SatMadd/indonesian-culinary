'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { sanitizeNextPath } from '@/lib/site-url';
import { translateAuthError } from '@/lib/auth/errors';
import { checkAuthRateLimitAction } from '../actions';
import { ArrowLeft, Mail, Lock, CheckCircle2 } from 'lucide-react';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get('next'), '/');
  const queryError = searchParams.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState(() =>
    queryError ? translateAuthError(queryError, 'login') : '',
  );
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const isConfigured = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!isConfigured) {
      setErrorMsg(
        'Supabase belum dikonfigurasi. Pastikan variabel lingkungan NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY telah diatur.',
      );
      return;
    }

    setLoading(true);

    try {
      const rate = await checkAuthRateLimitAction('login');
      if (!rate.allowed) {
        setErrorMsg(rate.error || 'Terlalu banyak percobaan masuk.');
        setLoading(false);
        return;
      }
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setErrorMsg(translateAuthError(error.message, 'login'));
      } else {
        setSuccessMsg('Masuk berhasil! Mengarahkan...');
        router.replace(nextPath);
        router.refresh();
      }
    } catch (err: unknown) {
      setErrorMsg(translateAuthError(err instanceof Error ? err.message : null, 'login'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative z-10 w-full max-w-[420px] bg-surface rounded-3xl shadow-xl border border-border p-8 flex flex-col gap-6 transition-colors">
      <div className="flex flex-col gap-2">
        <Link
          href="/"
          className="flex items-center gap-1 text-xs text-ink-muted hover:text-primary transition-colors mb-2 self-start"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Beranda</span>
        </Link>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center text-white font-bold text-sm">
            E
          </div>
          <span className="font-extrabold text-sm text-primary uppercase tracking-wider">
            Enaknyo
          </span>
        </div>
        <h1 className="text-2xl font-semibold font-display text-ink leading-tight">
          Selamat Datang Kembali
        </h1>
        <p className="text-xs text-ink-muted">
          Masuk untuk menyimpan resep favorit, berbelanja meal-kit, atau mengelola toko Anda.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold leading-relaxed">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-2xl bg-primary/10 border border-primary/25 text-primary text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleLogin} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink-muted uppercase tracking-wider">
            Email
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
            <input
              type="email"
              required
              placeholder="nama@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-border text-sm focus:outline-none focus:border-primary bg-bg text-ink placeholder:text-ink-muted/60"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink-muted uppercase tracking-wider">
            Kata Sandi
          </label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
            <input
              type="password"
              required
              placeholder="Masukkan kata sandi"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-border text-sm focus:outline-none focus:border-primary bg-bg text-ink placeholder:text-ink-muted/60"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full h-11 mt-2 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 text-white font-bold text-sm transition-all active:scale-[0.98] cursor-pointer"
        >
          {loading ? 'Memproses...' : 'Masuk'}
        </button>
      </form>

      <div className="text-center text-xs text-ink-muted">
        Belum punya akun?{' '}
        <Link href="/register" className="font-bold text-primary hover:underline">
          Daftar Sekarang
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-bg font-sans p-6 transition-colors">
      <Suspense fallback={<div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
