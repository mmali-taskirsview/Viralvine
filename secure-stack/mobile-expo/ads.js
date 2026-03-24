import mobileAds, {
  AdEventType,
  AppOpenAd,
  InterstitialAd,
  RewardedAd,
  RewardedAdEventType,
  TestIds,
} from 'react-native-google-mobile-ads';

export const adUnitIds = {
  banner: process.env.EXPO_PUBLIC_ADMOB_BANNER_UNIT_ID || TestIds.BANNER,
  interstitial: process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_UNIT_ID || TestIds.INTERSTITIAL,
  rewarded: process.env.EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID || TestIds.REWARDED,
  appOpen: process.env.EXPO_PUBLIC_ADMOB_APP_OPEN_UNIT_ID || TestIds.APP_OPEN,
  native: process.env.EXPO_PUBLIC_ADMOB_NATIVE_UNIT_ID || TestIds.NATIVE,
};

let initialized = false;
let interstitialReady = false;
let rewardedReady = false;
let appOpenReady = false;

const interstitialAd = InterstitialAd.createForAdRequest(adUnitIds.interstitial);
const rewardedAd = RewardedAd.createForAdRequest(adUnitIds.rewarded);
const appOpenAd = AppOpenAd.createForAdRequest(adUnitIds.appOpen);

function registerInterstitial(onEvent) {
  interstitialAd.addAdEventListener(AdEventType.LOADED, () => {
    interstitialReady = true;
  });
  interstitialAd.addAdEventListener(AdEventType.CLOSED, () => {
    interstitialReady = false;
    interstitialAd.load();
  });
  interstitialAd.addAdEventListener(AdEventType.IMPRESSION, () => {
    onEvent('interstitial_break', 'impression');
  });
  interstitialAd.addAdEventListener(AdEventType.CLICKED, () => {
    onEvent('interstitial_break', 'click');
  });
}

function registerRewarded(onEvent) {
  rewardedAd.addAdEventListener(AdEventType.LOADED, () => {
    rewardedReady = true;
  });
  rewardedAd.addAdEventListener(AdEventType.CLOSED, () => {
    rewardedReady = false;
    rewardedAd.load();
  });
  rewardedAd.addAdEventListener(AdEventType.IMPRESSION, () => {
    onEvent('rewarded_bonus', 'impression');
  });
  rewardedAd.addAdEventListener(AdEventType.CLICKED, () => {
    onEvent('rewarded_bonus', 'click');
  });
  rewardedAd.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
    onEvent('rewarded_bonus', 'reward', 0.02);
  });
}

function registerAppOpen(onEvent) {
  appOpenAd.addAdEventListener(AdEventType.LOADED, () => {
    appOpenReady = true;
  });
  appOpenAd.addAdEventListener(AdEventType.CLOSED, () => {
    appOpenReady = false;
    appOpenAd.load();
  });
  appOpenAd.addAdEventListener(AdEventType.IMPRESSION, () => {
    onEvent('app_open', 'app_open');
  });
  appOpenAd.addAdEventListener(AdEventType.CLICKED, () => {
    onEvent('app_open', 'click');
  });
}

export async function initializeAds(onEvent) {
  if (initialized) return;
  await mobileAds().initialize();
  registerInterstitial(onEvent);
  registerRewarded(onEvent);
  registerAppOpen(onEvent);
  interstitialAd.load();
  rewardedAd.load();
  appOpenAd.load();
  initialized = true;
}

export function showInterstitialAd() {
  if (!interstitialReady) return false;
  interstitialAd.show();
  return true;
}

export function showRewardedAd() {
  if (!rewardedReady) return false;
  rewardedAd.show();
  return true;
}

export function showAppOpenAd() {
  if (!appOpenReady) return false;
  appOpenAd.show();
  return true;
}

// ===== MEDIATION NETWORK INITIALIZATION STUBS =====
// These functions can be implemented as mediation adapters are added.
// See MEDIATION_ADAPTERS_SETUP.md for full implementation details.

export async function initializeMetaAds(onEvent) {
  console.log('Meta Ads initialization placeholder - implement via react-native-audience-network-sdk');
  // TODO: Import FacebookAudienceNetwork and initialize
}

export async function initializeAppLovinAds(onEvent) {
  console.log('AppLovin initialization placeholder - implement via react-native-applovin-max');
  // TODO: Import AppLovinMAX and initialize
}

export async function initializeUnityAds(onEvent) {
  console.log('Unity Ads initialization placeholder - implement via react-native-unity-ads');
  // TODO: Import UnityAds and initialize
}

export function showMetaInterstitial() {
  console.log('Meta interstitial not implemented');
  return false;
}

export function showMetaRewarded() {
  console.log('Meta rewarded not implemented');
  return false;
}

export function showAppLovinInterstitial() {
  console.log('AppLovin interstitial not implemented');
  return false;
}

export function showAppLovinRewarded() {
  console.log('AppLovin rewarded not implemented');
  return false;
}

export function showUnityInterstitial() {
  console.log('Unity interstitial not implemented');
  return false;
}

export function showUnityRewarded() {
  console.log('Unity rewarded not implemented');
  return false;
}
