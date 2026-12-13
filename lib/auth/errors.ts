export function translateAuthError(
  message?: string | null,
  context: 'login' | 'register' = 'login',
): string {
  const raw = (message || '').trim().toLowerCase();

  if (!raw) {
    return context === 'register'
      ? 'Pendaftaran gagal. Silakan periksa kembali data Anda.'
      : 'Gagal masuk. Silakan coba kembali.';
  }

  if (raw === 'auth_callback_failed') {
    return 'Tautan konfirmasi tidak valid atau sudah kedaluwarsa. Silakan masuk atau daftar ulang.';
  }

  if (
    raw.includes('already registered') ||
    raw.includes('user_already_exists') ||
    raw.includes('already exists')
  ) {
    return 'Email ini sudah terdaftar. Silakan masuk atau gunakan alamat email lain.';
  }

  if (
    raw.includes('weak_password') ||
    raw.includes('weak password') ||
    raw.includes('at least 6 characters') ||
    raw.includes('password should be')
  ) {
    return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter dengan kombinasi huruf dan angka.';
  }

  if (
    raw.includes('invalid login credentials') ||
    raw.includes('invalid_credentials')
  ) {
    return 'Email atau kata sandi salah. Periksa kembali lalu coba lagi.';
  }

  if (raw.includes('email not confirmed') || raw.includes('email_not_confirmed')) {
    return 'Email Anda belum dikonfirmasi. Cek kotak masuk atau folder spam Anda.';
  }

  if (
    raw.includes('rate limit') ||
    raw.includes('too many requests') ||
    raw.includes('over_email_send_rate_limit')
  ) {
    return 'Terlalu banyak percobaan. Silakan tunggu beberapa saat sebelum mencoba lagi.';
  }

  if (
    raw.includes('invalid email') ||
    raw.includes('unable to validate email') ||
    raw.includes('email_address_invalid') ||
    raw.includes('invalid format')
  ) {
    return 'Format alamat email tidak valid. Pastikan penulisan email sudah benar.';
  }

  if (raw.includes('signup is disabled') || raw.includes('signups not allowed')) {
    return 'Pendaftaran akun baru sedang dinonaktifkan sementara.';
  }

  return context === 'register'
    ? 'Terjadi kesalahan saat mendaftarkan akun. Silakan coba lagi.'
    : 'Terjadi kesalahan saat masuk. Silakan coba lagi.';
}
