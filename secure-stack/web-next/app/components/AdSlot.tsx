'use client';

import { useEffect, useMemo, useState } from 'react';

type AdProvider = { id: string; name: string; priority: number };

type AdPlacement = {
  id: string;
  format: 'banner' | 'native' | 'interstitial' | 'rewarded' | 'app_open';
  status: 'enabled' | 'disabled';
};

type AdConfig = {
  mediation: string;
  providers: AdProvider[];
  placements: AdPlacement[];
};

type AdSlotProps = {
  placementId: string;
  format: AdPlacement['format'];
  className?: string;
};

const ADS_API = process.env.NEXT_PUBLIC_ADS_API_BASE_URL || 'http://localhost:3001';

const fallbackConfig: AdConfig = {
  mediation: 'open_mediation',
  providers: [
    { id: 'admob', name: 'AdMob', priority: 1 },
    { id: 'meta', name: 'Meta Audience Network', priority: 2 },
    { id: 'applovin', name: 'AppLovin', priority: 3 },
    { id: 'unity', name: 'Unity Ads', priority: 4 }
  ],
  placements: []
};

function pickProvider(providers: AdProvider[]) {
  if (!providers.length) return 'Mediation';
  return providers.slice().sort((a, b) => a.priority - b.priority)[0].name;
}

export default function AdSlot({ placementId, format, className }: AdSlotProps) {
  const [config, setConfig] = useState<AdConfig>(fallbackConfig);
  const [clicked, setClicked] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`${ADS_API}/api/ads/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!alive || !payload?.data) return;
        setConfig(payload.data as AdConfig);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, []);

  const providerName = useMemo(() => pickProvider(config.providers), [config.providers]);

  useEffect(() => {
    fetch(`${ADS_API}/api/ads/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ placementId, event: 'impression' })
    }).catch(() => null);
  }, [placementId]);

  function handleClick() {
    setClicked(true);
    fetch(`${ADS_API}/api/ads/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ placementId, event: 'click' })
    }).catch(() => null);
  }

  return (
    <aside className={`ad-slot ${format} ${className || ''}`.trim()}>
      <div className="ad-meta">
        <span className="ad-label">Sponsored</span>
        <span className="ad-provider">{providerName}</span>
      </div>
      <div className="ad-body">
        <strong>Ad Placement</strong>
        <p className="ad-copy">High eCPM placement optimized for {format.replace('_', ' ')}.</p>
      </div>
      <button type="button" className="ad-cta" onClick={handleClick}>
        {clicked ? 'Thanks' : 'Learn more'}
      </button>
    </aside>
  );
}
