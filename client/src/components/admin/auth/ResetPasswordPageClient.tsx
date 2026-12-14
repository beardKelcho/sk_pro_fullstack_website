'use client';
import React, { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { authApi } from '@/services/api/auth';
import PasswordInput from '@/components/ui/PasswordInput';

export default function ResetPasswordPageClient() {
  const token = useSearchParams().get('token') || '';
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    if (password !== confirmation) { setError('Şifreler eşleşmiyor'); return; }
    setBusy(true);
    try { await authApi.resetPassword({ token, password }); setComplete(true); }
    catch (error: any) { setError(error.response?.data?.message || 'Şifre yenilenemedi'); }
    finally { setBusy(false); }
  };
  return <main className="min-h-screen flex items-center justify-center bg-gray-950 p-4 text-white">
    <section className="w-full max-w-md rounded-xl bg-gray-900 p-8 space-y-5">
      <h1 className="text-2xl font-semibold">Şifrenizi yenileyin</h1>
      {complete ? <p role="status">Şifreniz yenilendi. Yeni şifrenizle giriş yapabilirsiniz.</p> : !token ?
        <p role="alert">Sıfırlama bağlantısı eksik. Yeni bir bağlantı isteyin.</p> :
        <form onSubmit={submit} className="space-y-4">
          <label htmlFor="newPassword" className="block">Yeni şifre</label>
          <PasswordInput id="newPassword" value={password} onChange={e => setPassword(e.target.value)} minLength={6} maxLength={128} required autoComplete="new-password" className="w-full rounded border bg-gray-800 p-3" />
          <label htmlFor="confirmPassword" className="block">Yeni şifre tekrar</label>
          <PasswordInput id="confirmPassword" value={confirmation} onChange={e => setConfirmation(e.target.value)} minLength={6} maxLength={128} required autoComplete="new-password" className="w-full rounded border bg-gray-800 p-3" />
          {error && <p role="alert" className="text-red-300">{error}</p>}
          <button disabled={busy} className="w-full rounded bg-blue-600 p-3 disabled:opacity-50">{busy ? 'Kaydediliyor…' : 'Şifreyi yenile'}</button>
        </form>}
      <Link href="/admin/login" className="block text-blue-300">Girişe dön</Link>
      {!complete && <Link href="/admin/forgot-password" className="block text-blue-300">Yeni bağlantı iste</Link>}
    </section>
  </main>;
}
