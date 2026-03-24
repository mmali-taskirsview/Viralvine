import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import NativeAdView, {
  AdBadge,
  CallToActionView,
  HeadlineView,
  TaglineView,
} from 'react-native-admob-native-ads';
import { adUnitIds } from './ads';

export default function NativeAdCard({ providerName, onEvent }) {
  const adRef = useRef(null);

  useEffect(() => {
    if (adRef.current?.loadAd) {
      adRef.current.loadAd();
    }
  }, []);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Sponsored</Text>
        <Text style={styles.provider}>{providerName}</Text>
      </View>
      <NativeAdView
        ref={adRef}
        adUnitID={adUnitIds.native}
        style={styles.nativeContainer}
        onAdLoaded={() => onEvent('native_feed', 'impression')}
        onAdClicked={() => onEvent('native_feed', 'click')}
      >
        <AdBadge style={styles.badge} />
        <HeadlineView style={styles.headline} />
        <TaglineView numberOfLines={2} style={styles.tagline} />
        <CallToActionView style={styles.cta} textStyle={styles.ctaText} />
      </NativeAdView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fffaf0',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#f2dfc1',
    gap: 8,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontSize: 12, fontWeight: '700', color: '#0f3b2f' },
  provider: { fontSize: 12, color: '#596474' },
  nativeContainer: { gap: 6 },
  badge: { alignSelf: 'flex-start' },
  headline: { fontSize: 16, fontWeight: '700', color: '#1f2937' },
  tagline: { color: '#596474' },
  cta: { backgroundColor: '#0b6f54', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  ctaText: { color: '#fff', fontWeight: '700' },
});
