'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  canModerate,
  parseRoleFromAccessToken,
  saveAdminSession,
} from '../../../lib/adminAuth';
import AdSlot from '../../components/AdSlot';

const API = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8080';

export default function AdminLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage('');

    try {
      const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const json = await res.json();

      if (!res.ok || !json.success || !json?.data?.access_token || !json?.data?.refresh_token) {
        setIsError(true);
        setMessage(json?.message || 'Login failed');
        return;
      }

      const accessToken = String(json.data.access_token);
      const refreshToken = String(json.data.refresh_token);
      const role = parseRoleFromAccessToken(accessToken);

      if (!canModerate(role)) {
        setIsError(true);
        setMessage('এই অ্যাকাউন্টে moderation access নেই।');
        return;
      }

      saveAdminSession({ accessToken, refreshToken, role });
      setIsError(false);
      setMessage('Login successful. Redirecting...');
      router.push('/admin');
    } catch {
      setIsError(true);
      setMessage('Network error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <div className="wrap">
        <section className="hero">
          <h1 className="h1">Admin and Moderator Login</h1>
          <p>মডারেশন ড্যাশবোর্ডে প্রবেশের জন্য লগইন করুন</p>
        </section>

        <AdSlot placementId="banner_admin_login" format="banner" />

        <form className="form card" style={{ marginTop: 16 }} onSubmit={onSubmit}>
          <label>Username or Email</label>
          <input
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="admin অথবা email"
            required
          />

          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            required
          />

          <button disabled={loading}>{loading ? 'Signing in...' : 'Sign in'}</button>
          {message && <p className={isError ? 'error' : 'success'}>{message}</p>}
        </form>
      </div>
    </main>
  );
}