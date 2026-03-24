# Ad Network Mediation Adapters Setup Guide

This guide covers integrating Meta Audience Network, AppLovin, and Unity Ads with Google Mobile Ads via mediation. The ViralVine architecture uses `open_mediation` (open bidding) to enable competitive bidding across all networks.

---

## 1. Meta Audience Network (Facebook Ads)

### 1.1 Prerequisites
- Meta Business Account with Ads Manager access
- AdMob linked to Meta Business Manager
- Android/iOS app registered in Meta App Center
- Google Mobile Ads SDK (already configured)

### 1.2 Installation

```bash
cd secure-stack/mobile-expo
npm install react-native-audience-network-sdk
eas plugin add react-native-fbsdk-next
npx expo prebuild --clean
```

### 1.3 AdMob Console Configuration

1. **Link Meta Account to AdMob:**
   - Go to AdMob > Mediation > Mediation Groups
   - Create new "Meta Audience Network" mediation group
   - Select ad format (Banner, Interstitial, Rewarded)
   - Add Meta Audience Network adapter

2. **Add Ad Units:**
   - Get Facebook Placement IDs from Meta App Center
   - In AdMob mediation setup, map:
     - AdMob Unit ID → Facebook Placement ID
     - Set bid floor (start with $0.50 for banners)

### 1.4 Environment Variables

Add to `.env.production`:

```bash
# Meta Audience Network Configuration
EXPO_PUBLIC_META_APP_ID=YOUR_META_APP_ID
EXPO_PUBLIC_META_CLIENT_TOKEN=YOUR_FACEBOOK_CLIENT_TOKEN

# Meta Placement IDs (get from Meta App Center)
EXPO_PUBLIC_META_PLACEMENT_ID_BANNER_HOME=your_banner_placement_id
EXPO_PUBLIC_META_PLACEMENT_ID_INTERSTITIAL=your_interstitial_placement_id
EXPO_PUBLIC_META_PLACEMENT_ID_REWARDED=your_rewarded_placement_id
```

### 1.5 Code Integration

**1. Initialize Meta SDK in `ads.js`:**

```javascript
import { FacebookAudienceNetwork } from 'react-native-audience-network-sdk';

export async function initializeMetaAds(onEvent) {
  try {
    await FacebookAudienceNetwork.initialize();
    console.log('Meta Audience Network initialized');
    
    // Register impression/click listeners
    FacebookAudienceNetwork.addEventListener('impressionLog', () => {
      onEvent({ 
        placement: 'meta_banner', 
        event: 'impression',
        revenue: 0 // Meta reports revenue separately via postback
      });
    });
    
    FacebookAudienceNetwork.addEventListener('impressionLogged', (data) => {
      console.log('Meta impression logged:', data);
    });
  } catch (err) {
    console.error('Meta initialization failed:', err);
  }
}

export async function loadMetaBannerAd(placementId) {
  try {
    const bannerView = new FacebookAudienceNetwork.BannerAdView({
      placementId,
      dimensions: 'BANNER_320_50',
    });
    
    bannerView.addEventListener('onAdLoaded', () => {
      console.log('Meta banner loaded');
    });
    
    bannerView.addEventListener('onError', (err) => {
      console.error('Meta banner error:', err);
    });
    
    bannerView.load();
    return bannerView;
  } catch (err) {
    console.error('Meta banner load failed:', err);
    return null;
  }
}
```

**2. Update `App.js` to include Meta banners:**

```javascript
import { initializeMetaAds, loadMetaBannerAd } from './ads';

useEffect(() => {
  initializeAds(trackAdEvent);
  initializeMetaAds(trackAdEvent);
  
  // Load Meta banner
  const metaBanner = loadMetaBannerAd(
    process.env.EXPO_PUBLIC_META_PLACEMENT_ID_BANNER_HOME
  );
}, []);
```

### 1.6 Revenue Tracking

Meta sends revenue via **server-to-server postback URLs**:

1. In Meta App Center > Settings > Basic
2. Set postback URL: `https://your-backend.com/api/ads/meta-postback`

2. **Backend handler** (`simple-backend/server.js`):

```javascript
app.post('/api/ads/meta-postback', (req, res) => {
  const { placement_id, event, revenue_micros } = req.body;
  
  const revenueUSD = revenue_micros / 1_000_000;
  
  pool.query(
    'INSERT INTO ad_events (placement_id, event, revenue, created_at) VALUES ($1, $2, $3, NOW())',
    [placement_id, event, revenueUSD],
    (err) => {
      if (err) console.error('Postback insert failed:', err);
      res.json({ status: 'ok' });
    }
  );
});
```

### 1.7 Testing

Use Meta test placement IDs during development:
- Banner: `IMG_16_9_APP_INSTALL#${YOUR_APP_ID}` (test unit)
- Interstitial: `INTER_APP_INSTALL#${YOUR_APP_ID}` (test unit)
- Rewarded: `REWARDED_INTERSTITIAL#${YOUR_APP_ID}` (test unit)

---

## 2. AppLovin

### 2.1 Prerequisites
- AppLovin account with app registered
- AppLovin SDK key (from AppLovin dashboard)
- AdMob mediation adapter for AppLovin

### 2.2 Installation

```bash
cd secure-stack/mobile-expo
npm install react-native-applovin-max
eas plugin add react-native-applovin-max
npx expo prebuild --clean
```

### 2.3 AdMob Console Configuration

1. **Add AppLovin Adapter to Mediation Group:**
   - AdMob > Mediation > Mediation Groups
   - Add AppLovin MAX adapter to existing group
   - Map AppLovin Placement IDs to AdMob units
   - Set bid floor ($0.40 recommended for banners)

2. **Configure in AppLovin Dashboard:**
   - App Settings > SDK Configuration
   - Enable Mediation (select Google Mobile Ads)
   - List AdMob App IDs for cross-promotion

### 2.4 Environment Variables

```bash
# AppLovin Configuration
EXPO_PUBLIC_APPLOVIN_SDK_KEY=YOUR_APPLOVIN_SDK_KEY
EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_BANNER=banner_home_placement
EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_INTERSTITIAL=interstitial_placement
EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_REWARDED=rewarded_placement
```

### 2.5 Code Integration

**1. Initialize AppLovin in `ads.js`:**

```javascript
import AppLovinMAX from 'react-native-applovin-max';

export async function initializeAppLovinAds(onEvent) {
  try {
    // Initialize AppLovin SDK
    const sdkKey = process.env.EXPO_PUBLIC_APPLOVIN_SDK_KEY;
    AppLovinMAX.initialize(sdkKey);
    
    // Load ads
    const bannerId = process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_BANNER;
    AppLovinMAX.loadBannerAd(bannerId);
    
    AppLovinMAX.loadInterstitialAd(
      process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_INTERSTITIAL
    );
    
    AppLovinMAX.loadRewardedAd(
      process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_REWARDED
    );
    
    // Register event listeners
    AppLovinMAX.addEventListener('OnBannerAdLoaded', () => {
      onEvent({ placement: 'applovin_banner', event: 'impression', revenue: 0 });
    });
    
    AppLovinMAX.addEventListener('OnBannerAdClicked', () => {
      onEvent({ placement: 'applovin_banner', event: 'click', revenue: 0 });
    });
    
    AppLovinMAX.addEventListener('OnInterstitialAdDisplayed', () => {
      onEvent({ placement: 'applovin_interstitial', event: 'impression', revenue: 0 });
    });
    
    AppLovinMAX.addEventListener('OnRewardedAdReceivedReward', (reward) => {
      onEvent({ 
        placement: 'applovin_rewarded', 
        event: 'rewarded', 
        revenue: 0 
      });
    });
    
    console.log('AppLovin MAX initialized');
  } catch (err) {
    console.error('AppLovin initialization failed:', err);
  }
}

export function showAppLovinInterstitial() {
  const placementId = process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_INTERSTITIAL;
  if (AppLovinMAX.isInterstitialAdReady(placementId)) {
    AppLovinMAX.showInterstitialAd(placementId);
    return true;
  }
  return false;
}

export function showAppLovinRewarded() {
  const placementId = process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_REWARDED;
  if (AppLovinMAX.isRewardedAdReady(placementId)) {
    AppLovinMAX.showRewardedAd(placementId);
    return true;
  }
  return false;
}
```

**2. Update `App.js`:**

```javascript
import { initializeAppLovinAds, showAppLovinRewarded } from './ads';

useEffect(() => {
  initializeAds(trackAdEvent);
  initializeAppLovinAds(trackAdEvent);
}, []);

// Call when user completes report:
const handleReportSubmit = async () => {
  // ... submission logic
  showAppLovinRewarded(); // Show rewarded ad
};
```

### 2.6 Server-Side Revenue Webhook

AppLovin sends revenue via webhook. Configure in AppLovin Dashboard > Integrations:

Webhook URL: `https://your-backend.com/api/ads/applovin-webhook`

**Backend handler:**

```javascript
app.post('/api/ads/applovin-webhook', (req, res) => {
  const { ad_unit_id, event_type, revenue_cents } = req.body;
  
  const revenueUSD = revenue_cents / 100;
  
  pool.query(
    'INSERT INTO ad_events (placement_id, event, revenue, created_at) VALUES ($1, $2, $3, NOW())',
    [ad_unit_id, event_type, revenueUSD],
    (err) => {
      if (err) console.error('AppLovin webhook insert failed:', err);
      res.json({ status: 'processed' });
    }
  );
});
```

### 2.7 Testing

Use AppLovin test app ID for development:
- Test App ID: `c633e51d3b669b4d` (AppLovin demo)
- Test Banner: `b6e47b91b3b28c0c`
- Test Interstitial: `518f4b074ff59d6f`

---

## 3. Unity Ads

### 3.1 Prerequisites
- Unity Ads account (now part of Unity Cloud)
- Game ID from Unity Dashboard
- AdMob mediation adapter enabled

### 3.2 Installation

```bash
cd secure-stack/mobile-expo
npm install react-native-unity-ads
eas plugin add react-native-unity-ads
npx expo prebuild --clean
```

### 3.3 AdMob Console Configuration

1. **Add Unity Ads Adapter:**
   - AdMob > Mediation
   - Add "Unity Ads" to mediation group
   - Link Unity Game ID
   - Map placement IDs to AdMob units
   - Set bid floor ($0.30 recommended)

2. **In Unity Dashboard:**
   - Monetization > Projects > Your Game
   - Enable AdMob mediation
   - Add AdMob App IDs

### 3.4 Environment Variables

```bash
# Unity Ads Configuration
EXPO_PUBLIC_UNITY_GAME_ID=5555555
EXPO_PUBLIC_UNITY_PLACEMENT_BANNER=banner_home
EXPO_PUBLIC_UNITY_PLACEMENT_INTERSTITIAL=interstitial
EXPO_PUBLIC_UNITY_PLACEMENT_REWARDED=rewarded
```

### 3.5 Code Integration

**1. Initialize Unity Ads in `ads.js`:**

```javascript
import UnityAds from 'react-native-unity-ads';

export async function initializeUnityAds(onEvent) {
  try {
    const gameId = process.env.EXPO_PUBLIC_UNITY_GAME_ID;
    
    UnityAds.initialize(gameId, {
      testMode: __DEV__,
      loadBannerWithPlayerPrefs: true,
    });
    
    // Register listeners
    UnityAds.addEventListener('ready', (placementId) => {
      console.log(`Unity ads ready for placement: ${placementId}`);
    });
    
    UnityAds.addEventListener('start', (placementId) => {
      onEvent({ placement: `unity_${placementId}`, event: 'impression', revenue: 0 });
    });
    
    UnityAds.addEventListener('complete', (placementId) => {
      onEvent({ placement: `unity_${placementId}`, event: 'completed', revenue: 0 });
    });
    
    UnityAds.addEventListener('error', (error) => {
      console.error('Unity Ads error:', error);
    });
    
    // Start banner
    const bannerPlacement = process.env.EXPO_PUBLIC_UNITY_PLACEMENT_BANNER;
    UnityAds.loadBannerAd(bannerPlacement);
    
    console.log('Unity Ads initialized');
  } catch (err) {
    console.error('Unity Ads initialization failed:', err);
  }
}

export function showUnityInterstitial() {
  const placementId = process.env.EXPO_PUBLIC_UNITY_PLACEMENT_INTERSTITIAL;
  if (UnityAds.isReady(placementId)) {
    UnityAds.show(placementId);
    return true;
  }
  return false;
}

export function showUnityRewarded() {
  const placementId = process.env.EXPO_PUBLIC_UNITY_PLACEMENT_REWARDED;
  if (UnityAds.isReady(placementId)) {
    UnityAds.show(placementId);
    return true;
  }
  return false;
}
```

**2. Update `App.js`:**

```javascript
import { initializeUnityAds, showUnityRewarded } from './ads';

useEffect(() => {
  initializeAds(trackAdEvent);
  initializeUnityAds(trackAdEvent);
}, []);

// Usage:
const handleRewardCompletion = () => {
  showUnityRewarded();
};
```

### 3.6 Server-Side Configuration

Unity sends revenue via **postback URLs**. Configure in Unity Dashboard > Monetization > Mediation Settings:

Webhook URL: `https://your-backend.com/api/ads/unity-postback`

**Backend handler:**

```javascript
app.post('/api/ads/unity-postback', (req, res) => {
  const { placement_id, event, revenue } = req.body;
  
  pool.query(
    'INSERT INTO ad_events (placement_id, event, revenue, created_at) VALUES ($1, $2, $3, NOW())',
    [placement_id, event, revenue],
    (err) => {
      if (err) console.error('Unity postback insert failed:', err);
      res.json({ status: 'ok' });
    }
  );
});
```

### 3.7 Testing

Unity provides test placement IDs built-in:
- Test Banner: `banner` (automatically serves test ads in debug)
- Test Interstitial: `interstitial` (test ads)
- Test Rewarded: `rewardedVideo` (test ads)

---

## 4. Mediation Priority & eCPM Management

### 4.1 Open Bidding (Recommended)

Open bidding allows all networks to bid simultaneously for each impression:

**AdMob Configuration:**
```
Mediation Group → Google Mobile Ads Network
├─ AdMob (priority 0 - always eligible)
├─ Meta Audience Network (priority 1, $0.50 floor)
├─ AppLovin MAX (priority 2, $0.40 floor)
└─ Unity Ads (priority 3, $0.30 floor)
```

All networks receive requests simultaneously. Winner determined by highest bid.

### 4.2 Waterfall (Legacy)

If open bidding unavailable, configure sequential fallback:

```
Try AdMob → Meta → AppLovin → Unity → House Ads
```

Configure in AdMob Mediation Groups with manual order.

### 4.3 Ad Unit Mapping

Create mapping table for all placements:

| Placement | AdMob Unit ID | Meta ID | AppLovin ID | Unity ID |
|-----------|------|---------|------------|----------|
| banner_home | ca-app-pub...1 | 1234567 | unit1 | banner |
| interstitial | ca-app-pub...2 | 1234568 | unit2 | interstitial |
| rewarded | ca-app-pub...3 | 1234569 | unit3 | rewarded |
| native_feed | ca-app-pub...4 | 1234570 | — | — |

Store in `secure-stack/mobile-expo/.env.production` or secure backend config.

### 4.4 eCPM Tracking by Network

Extend `ad_events` table to track network source:

```sql
ALTER TABLE ad_events ADD COLUMN network TEXT DEFAULT 'admob';
CREATE INDEX idx_events_network ON ad_events(network, placement_id, created_at);
```

Update event tracking in frontend:

```javascript
trackAdEvent({
  placement: 'banner_home',
  event: 'impression',
  revenue: 0.25,
  network: 'meta_audience_network' // or 'applovin', 'unity'
});
```

Dashboard can then compare per-network eCPM:

```sql
SELECT 
  network,
  placement_id,
  DATE(created_at) as day,
  COUNT(*) as impressions,
  COALESCE(SUM(revenue), 0) as revenue,
  COALESCE(SUM(revenue), 0) / COUNT(*) * 1000 as ecpm
FROM ad_events
WHERE event = 'impression'
GROUP BY network, placement_id, DATE(created_at)
ORDER BY ecpm DESC;
```

---

## 5. Deployment Checklist

### 5.1 Before Production

- [ ] Test all mediation networks with test IDs
- [ ] Verify server-side revenue webhooks receive data
- [ ] Check eCPM trends in admin dashboard
- [ ] Set appropriate bid floors per network
- [ ] Update `.env.production` with real credentials
- [ ] Enable open bidding in AdMob
- [ ] Add app to Google Play and App Store
- [ ] Submit AdMob account for review
- [ ] Test production build with real ad units
- [ ] Set up monitoring/alerts for failed webhooks

### 5.2 Launch Steps

```bash
# 1. Build production APK/IPA
npm run eas:build:android  # or :ios

# 2. Deploy backend with webhook handlers
npm run deploy:backend

# 3. Upload to Play Store / App Store
eas submit -p android
eas submit -p ios

# 4. Monitor first 24 hours
- Check dashboard for impressions/revenue
- Verify all networks bidding
- Monitor backoff retry logs
```

### 5.3 Post-Launch Optimization

- Wait 7 days for statistically significant data
- Compare eCPM by network from dashboard trends
- Adjust bid floors based on performance
- Consider reordering priority if significant differences
- A/B test placement locations for higher eCPM

---

## 6. Troubleshooting

| Issue | Cause | Solution |
|-------|-------|----------|
| No ads showing | Mediation not enabled | Verify in AdMob Console: Mediation → Status = Active |
| Revenue = $0 | Webhooks not configured | Check webhook URLs in Meta/AppLovin/Unity dashboards |
| Low eCPM | Poor bid floor settings | Start with $0.50, adjust after 7 days of data |
| SDK conflicts | Multiple ad SDKs competing | Use mediation exclusively, remove direct network SDKs |
| 404 on webhook | Wrong backend URL | Verify https://, CORS, and route exists in express server |

---

## 7. Reference Links

- [Google Mobile Ads Mediation Setup](https://developers.google.com/admob/android/mediation)
- [Meta Audience Network Docs](https://developers.facebook.com/docs/audience-network)
- [AppLovin MAX Documentation](https://dash.applovin.com/documentation/mediation/react-native/getting-started)
- [Unity Ads Integration](https://docs.unity.com/ads/en-us/manual/)
- [Open Bidding Best Practices](https://support.google.com/admob/answer/7383380)

---

**Status:** Complete mediation architecture ready for multi-network revenue optimization. Credentials can be added incrementally as accounts are set up.
