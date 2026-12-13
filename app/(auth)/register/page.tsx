'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { getAuthCallbackUrl } from '@/lib/site-url';
import { translateAuthError } from '@/lib/auth/errors';
import { checkAuthRateLimitAction } from '../actions';
import { ArrowLeft, Mail, Lock, CheckCircle2, Store, User } from 'lucide-react';

export default function RegisterPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [registerAsShop, setRegisterAsShop] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const isConfigured = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    if (!isConfigured) {
      setErrorMsg(
        'Supabase belum dikonfigurasi. Pastikan variabel lingkungan NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY telah diatur.',
      );
      return;
    }

    setLoading(true);

    try {
      const rate = await checkAuthRateLimitAction('register');
      if (!rate.allowed) {
        setErrorMsg(rate.error || 'Terlalu banyak percobaan pendaftaran.');
        setLoading(false);
        return;
      }
      const supabase = createClient();
      const targetPath = registerAsShop ? '/shop/register' : '/';
      const emailRedirectTo = getAuthCallbackUrl(targetPath);

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
          data: {
            display_name: displayName.trim() || email.split('@')[0],
          },
        },
      });

      if (error) {
        setErrorMsg(translateAuthError(error.message, 'register'));
      } else if (
        data?.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        // Supabase returns an empty identities array instead of an error when email already exists and confirmation is on
        setErrorMsg(translateAuthError('User already registered', 'register'));
      } else if (data?.session) {
        if (data.user) {
          const { data: existingProfile } = await supabase
            .from('profiles')
            .select('id')
            .eq('id', data.user.id)
            .maybeSingle();

          if (!existingProfile) {
            await supabase.from('profiles').insert({
              id: data.user.id,
              display_name: displayName.trim() || email.split('@')[0],
              role: 'customer',
            });
          }
        }

        setSuccessMsg(
          registerAsShop
            ? 'Pendaftaran berhasil! Mengarahkan ke formulir pendaftaran toko...'
            : 'Pendaftaran berhasil! Mengarahkan ke beranda...',
        );
        router.replace(targetPath);
        router.refresh();
      } else {
        setSuccessMsg(
          registerAsShop
            ? 'Cek email Anda untuk konfirmasi. Setelah klik tautan konfirmasi, Anda akan langsung diarahkan ke formulir pendaftaran toko.'
            : 'Cek email Anda untuk konfirmasi sebelum masuk.',
        );
        setEmail('');
        setPassword('');
        setConfirmPassword('');
      }
    } catch (err: unknown) {
      setErrorMsg(
        translateAuthError(err instanceof Error ? err.message : null, 'register'),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-bg font-sans p-6 transition-colors">
      <div className="relative z-10 w-full max-w-[440px] bg-surface rounded-3xl shadow-xl border border-border p-8 flex flex-col gap-6 transition-colors">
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
            Buat Akun Baru
          </h1>
          <p className="text-xs text-ink-muted">
            Daftar untuk belanja meal-kit Nusantara, menyimpan resep, atau membuka toko mitra.
          </p>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold leading-relaxed">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="p-4 rounded-2xl bg-primary/10 border border-primary/25 text-primary text-xs font-semibold flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span className="font-bold">Registrasi Sukses!</span>
            </div>
            <p className="leading-relaxed font-medium">{successMsg}</p>
          </div>
        )}

        <form onSubmit={handleRegister} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink-muted uppercase tracking-wider">
              Nama Lengkap
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
              <input
                type="text"
                required
                placeholder="Nama tampilan Anda"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-border text-sm focus:outline-none focus:border-primary bg-bg text-ink"
              />
            </div>
          </div>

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
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-border text-sm focus:outline-none focus:border-primary bg-bg text-ink"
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
                minLength={6}
                placeholder="Minimal 6 karakter"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-border text-sm focus:outline-none focus:border-primary bg-bg text-ink"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink-muted uppercase tracking-wider">
              Konfirmasi Kata Sandi
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Ulangi kata sandi"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-border text-sm focus:outline-none focus:border-primary bg-bg text-ink"
              />
            </div>
          </div>

          {/* Daftar sebagai Toko toggle */}
          <label className="flex items-start gap-3 p-3.5 rounded-xl border border-border bg-surface-muted cursor-pointer hover:border-primary transition-colors">
            <input
              type="checkbox"
              checked={registerAsShop}
              onChange={(e) => setRegisterAsShop(e.target.checked)}
              className="mt-0.5 accent-primary w-4 h-4 rounded"
            />
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-primary" />
                Daftar sebagai Toko (Mitra Penjual Meal-Kit)
              </span>
              <span className="text-[11px] text-ink-muted">
                Setelah akun dibuat, Anda akan diarahkan untuk melengkapi profil dan dokumen verifikasi toko.
              </span>
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 mt-1 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 text-white font-bold text-sm transition-all active:scale-[0.98] cursor-pointer"
          >
            {loading ? 'Mendaftar...' : registerAsShop ? 'Buat Akun & Lanjut Daftar Toko' : 'Buat Akun'}
          </button>
        </form>

        <div className="text-center text-xs text-ink-muted">
          Sudah punya akun?{' '}
          <Link href="/login" className="font-bold text-primary hover:underline">
            Masuk
          </Link>
        </div>
      </div>
    </div>
  );
}
