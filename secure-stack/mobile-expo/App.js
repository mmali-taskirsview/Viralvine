import React, { useEffect, useState } from 'react';
import { SafeAreaView, View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { adUnitIds, initializeAds, showAppOpenAd, showInterstitialAd, showRewardedAd } from './ads';
import NativeAdCard from './NativeAdCard';

const API = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:8080';
const ADS_API = process.env.EXPO_PUBLIC_ADS_API_BASE_URL || 'http://localhost:3001';

const fallbackAdConfig = {
  mediation: 'open_mediation',
  providers: [
    { id: 'admob', name: 'AdMob', priority: 1 },
    { id: 'meta', name: 'Meta Audience Network', priority: 2 },
    { id: 'applovin', name: 'AppLovin', priority: 3 },
    { id: 'unity', name: 'Unity Ads', priority: 4 },
  ],
  placements: [
    { id: 'banner_home', format: 'banner', status: 'enabled' },
    { id: 'native_feed', format: 'native', status: 'enabled' },
    { id: 'interstitial_break', format: 'interstitial', status: 'enabled' },
    { id: 'rewarded_bonus', format: 'rewarded', status: 'enabled' },
    { id: 'app_open', format: 'app_open', status: 'enabled' },
  ],
};

export default function App() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [refreshToken, setRefreshToken] = useState('');

  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [division, setDivision] = useState('dhaka');
  const [district, setDistrict] = useState('Dhaka');
  const [category, setCategory] = useState('problem');
  const [result, setResult] = useState('');
  const [adConfig, setAdConfig] = useState(fallbackAdConfig);
  const [adMessage, setAdMessage] = useState('');

  useEffect(() => {
    let alive = true;
    fetch(`${ADS_API}/api/ads/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!alive || !payload?.data) return;
        setAdConfig(payload.data);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    initializeAds(trackAdEvent).then(() => {
      showAppOpenAd();
    });
  }, []);


  function pickProvider() {
    const providers = adConfig.providers || [];
    if (!providers.length) return 'Mediation';
    return providers.slice().sort((a, b) => a.priority - b.priority)[0].name;
  }

  function trackAdEvent(placementId, event, revenue) {
    return fetch(`${ADS_API}/api/ads/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ placementId, event, revenue }),
    }).catch(() => null);
  }

  function showInterstitial() {
    const shown = showInterstitialAd();
    setAdMessage(shown ? 'Interstitial shown.' : 'Interstitial not ready yet.');
  }

  function showRewarded() {
    const shown = showRewardedAd();
    setAdMessage(shown ? 'Rewarded ad shown.' : 'Rewarded ad not ready yet.');
  }

  async function clickBanner() {
    setAdMessage('Banner clicked.');
    await trackAdEvent('banner_home', 'click');
  }

  async function login() {
    setResult('Logging in...');
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setResult(data?.message || 'Login failed');
        return;
      }
      setToken(data.data.access_token);
      setRefreshToken(data.data.refresh_token);
      setResult('Login successful. Token ready.');
    } catch (e) {
      setResult('Login error');
    }
  }

  async function submitReport() {
    setResult('Submitting...');
    try {
      const res = await fetch(`${API}/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          division,
          district,
          upazila: null,
          title,
          details,
          fb_link: null,
          category,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setResult(data?.message || 'Submit failed');
        return;
      }
      setResult('Submitted. Waiting moderation.');
      await showInterstitial();
      setTitle('');
      setDetails('');
    } catch {
      setResult('Submit error');
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={styles.head}>viralvine Mobile</Text>
        <Text style={styles.sub}>Rust API integration starter</Text>

        <View style={styles.adCard}>
          <View style={styles.adRow}>
            <Text style={styles.adLabel}>Sponsored</Text>
            <Text style={styles.adProvider}>{pickProvider()}</Text>
          </View>
          <Text style={styles.adTitle}>Banner placement</Text>
          <Text style={styles.adCopy}>Mediation enabled for high eCPM.</Text>
          <BannerAd
            unitId={adUnitIds.banner}
            size={BannerAdSize.BANNER}
            onAdLoaded={() => trackAdEvent('banner_home', 'impression')}
            onAdClicked={clickBanner}
          />
        </View>

        <NativeAdCard providerName={pickProvider()} onEvent={trackAdEvent} />

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Login</Text>
          <TextInput style={styles.input} placeholder="Username or Email" value={identifier} onChangeText={setIdentifier} />
          <TextInput style={styles.input} placeholder="Password" secureTextEntry value={password} onChangeText={setPassword} />
          <TouchableOpacity style={styles.btn} onPress={login}><Text style={styles.btnText}>Get Token</Text></TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Submit Report</Text>
          <TextInput style={styles.input} placeholder="Division" value={division} onChangeText={setDivision} />
          <TextInput style={styles.input} placeholder="District" value={district} onChangeText={setDistrict} />
          <TextInput style={styles.input} placeholder="Category: problem|positive" value={category} onChangeText={setCategory} />
          <TextInput style={styles.input} placeholder="Title" value={title} onChangeText={setTitle} />
          <TextInput style={[styles.input, styles.area]} multiline placeholder="Details" value={details} onChangeText={setDetails} />
          <TouchableOpacity style={styles.btn} onPress={submitReport}><Text style={styles.btnText}>Submit</Text></TouchableOpacity>
        </View>

        <Text style={styles.note}>Token: {token ? `${token.slice(0, 18)}...` : 'none'}</Text>
        <Text style={styles.note}>Refresh: {refreshToken ? `${refreshToken.slice(0, 18)}...` : 'none'}</Text>
        <Text style={styles.result}>{result}</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Ad Breaks</Text>
          <TouchableOpacity style={styles.btn} onPress={showInterstitial}>
            <Text style={styles.btnText}>Show Interstitial</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btn} onPress={showRewarded}>
            <Text style={styles.btnText}>Show Rewarded</Text>
          </TouchableOpacity>
          <Text style={styles.note}>{adMessage}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f5f7f9' },
  wrap: { padding: 16, gap: 14 },
  head: { fontSize: 28, fontWeight: '800', color: '#006a4e' },
  sub: { color: '#596474' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#dde3ea', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: '#dde3ea', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#fff' },
  area: { minHeight: 90, textAlignVertical: 'top' },
  btn: { backgroundColor: '#006a4e', borderRadius: 10, paddingVertical: 10, alignItems: 'center', marginTop: 4 },
  btnText: { color: '#fff', fontWeight: '700' },
  note: { fontSize: 12, color: '#596474' },
  result: { color: '#0d6b4f', fontWeight: '600' },
  adCard: { backgroundColor: '#fffaf0', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#f2dfc1', gap: 6 },
  adRow: { flexDirection: 'row', justifyContent: 'space-between' },
  adLabel: { fontSize: 12, fontWeight: '700', color: '#0f3b2f' },
  adProvider: { fontSize: 12, color: '#596474' },
  adTitle: { fontWeight: '700', fontSize: 16 },
  adCopy: { color: '#596474' },
  adButton: { backgroundColor: '#0b6f54', borderRadius: 10, paddingVertical: 8, alignItems: 'center', marginTop: 4 },
  adButtonText: { color: '#fff', fontWeight: '700' },
});
