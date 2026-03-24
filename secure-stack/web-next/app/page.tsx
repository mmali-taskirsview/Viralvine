import AdSlot from './components/AdSlot';

type Report = {
  id: number;
  division: string;
  district: string;
  upazila?: string | null;
  title: string;
  details: string;
  category: 'problem' | 'positive';
  submitted_at: string;
};

const API = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3002/api';

async function getReports(): Promise<Report[]> {
  try {
    const res = await fetch(`${API}/reports?limit=20`, { cache: 'no-store' });
    if (!res.ok) return [];
    const json = await res.json();
    return json?.data || [];
  } catch {
    return [];
  }
}

export default async function HomePage() {
  const reports = await getReports();

  return (
    <main>
      <div className="wrap">
        <section className="hero">
          <h1 className="h1">বাংলাদেশ রিপোর্ট ফিড</h1>
          <p>Rust API থেকে লাইভ অনুমোদিত পোস্ট</p>
        </section>

        <AdSlot placementId="banner_home" format="banner" />

        <section className="grid">
          <AdSlot placementId="native_feed" format="native" className="card" />
          {reports.length === 0 && <div className="card">কোনো রিপোর্ট পাওয়া যায়নি।</div>}
          {reports.map((r) => (
            <article className="card" key={r.id}>
              <div className="row">
                <strong>{r.title}</strong>
                <span className={`badge ${r.category}`}>{r.category === 'problem' ? 'অভিযোগ' : 'উন্নয়ন'}</span>
              </div>
              <p className="small">{r.division} · {r.district}{r.upazila ? ` · ${r.upazila}` : ''}</p>
              <p>{r.details.slice(0, 180)}{r.details.length > 180 ? '...' : ''}</p>
            </article>
          ))}
        </section>
      </div>
    </main>
  );
}
