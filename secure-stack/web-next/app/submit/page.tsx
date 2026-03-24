'use client';

import { FormEvent, useState } from 'react';
import AdSlot from '../components/AdSlot';

const API = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3002/api';

type FormState = {
  division: string;
  district: string;
  upazila: string;
  title: string;
  details: string;
  fb_link: string;
  category: 'problem' | 'positive';
};

export default function SubmitPage() {
  const [form, setForm] = useState<FormState>({
    division: 'dhaka',
    district: '',
    upazila: '',
    title: '',
    details: '',
    fb_link: '',
    category: 'problem',
  });
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage('');

    try {
      const res = await fetch(`${API}/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...form,
          upazila: form.upazila || null,
          fb_link: form.fb_link || null,
        }),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        setIsError(true);
        setMessage(json?.message || 'Submission failed');
      } else {
        setIsError(false);
        setMessage('রিপোর্ট পেন্ডিং হিসেবে জমা হয়েছে।');
      }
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
          <h1 className="h1">নতুন রিপোর্ট দিন</h1>
          <p>JWT access token দিয়ে API-তে জমা দিন</p>
        </section>

        <AdSlot placementId="banner_submit" format="banner" />

        <form className="form card" onSubmit={onSubmit}>
          <label>Access Token</label>
          <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Bearer token" required />

          <label>Category</label>
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as 'problem' | 'positive' })}>
            <option value="problem">problem</option>
            <option value="positive">positive</option>
          </select>

          <label>Division</label>
          <input value={form.division} onChange={(e) => setForm({ ...form, division: e.target.value })} required />

          <label>District</label>
          <input value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} required />

          <label>Upazila</label>
          <input value={form.upazila} onChange={(e) => setForm({ ...form, upazila: e.target.value })} />

          <label>Title</label>
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />

          <label>Details</label>
          <textarea rows={5} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} required />

          <label>Facebook Link (optional)</label>
          <input value={form.fb_link} onChange={(e) => setForm({ ...form, fb_link: e.target.value })} />

          <button disabled={loading}>{loading ? 'Submitting...' : 'Submit'}</button>
          {message && <p className={isError ? 'error' : 'success'}>{message}</p>}
        </form>
      </div>
    </main>
  );
}
