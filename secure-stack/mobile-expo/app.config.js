const androidAppId =
  process.env.EXPO_PUBLIC_ADMOB_APP_ID_ANDROID ||
  'ca-app-pub-3940256099942544~3347511713';
const iosAppId =
  process.env.EXPO_PUBLIC_ADMOB_APP_ID_IOS ||
  'ca-app-pub-3940256099942544~1458002511';

// Meta Audience Network
const metaAppId = process.env.EXPO_PUBLIC_META_APP_ID || '';
const metaBannerPlacementId = process.env.EXPO_PUBLIC_META_PLACEMENT_ID_BANNER_HOME || '';
const metaInterstitialPlacementId = process.env.EXPO_PUBLIC_META_PLACEMENT_ID_INTERSTITIAL || '';
const metaRewardedPlacementId = process.env.EXPO_PUBLIC_META_PLACEMENT_ID_REWARDED || '';

// AppLovin
const appLovinSdkKey = process.env.EXPO_PUBLIC_APPLOVIN_SDK_KEY || '';
const appLovinBannerId = process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_BANNER || '';
const appLovinInterstitialId = process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_INTERSTITIAL || '';
const appLovinRewardedId = process.env.EXPO_PUBLIC_APPLOVIN_PLACEMENT_ID_REWARDED || '';

// Unity Ads
const unityGameId = process.env.EXPO_PUBLIC_UNITY_GAME_ID || '';
const unityBannerPlacement = process.env.EXPO_PUBLIC_UNITY_PLACEMENT_BANNER || '';
const unityInterstitialPlacement = process.env.EXPO_PUBLIC_UNITY_PLACEMENT_INTERSTITIAL || '';
const unityRewardedPlacement = process.env.EXPO_PUBLIC_UNITY_PLACEMENT_REWARDED || '';

module.exports = {
  expo: {
    name: 'viralvine',
    slug: 'viralvine-mobile',
    version: '1.0.0',
    orientation: 'portrait',
    userInterfaceStyle: 'light',
    splash: {
      resizeMode: 'contain',
      backgroundColor: '#ffffff'
    },
    ios: { supportsTablet: true },
    android: {},
    web: {},
    plugins: [
      [
        'react-native-google-mobile-ads',
        {
          android_app_id: androidAppId,
          ios_app_id: iosAppId
        }
      ]
    ],
    extra: {
      // Mediation configuration
      mediation: {
        meta: {
          appId: metaAppId,
          placements: {
            banner: metaBannerPlacementId,
            interstitial: metaInterstitialPlacementId,
            rewarded: metaRewardedPlacementId
          }
        },
        applovin: {
          sdkKey: appLovinSdkKey,
          placements: {
            banner: appLovinBannerId,
            interstitial: appLovinInterstitialId,
            rewarded: appLovinRewardedId
          }
        },
        unity: {
          gameId: unityGameId,
          placements: {
            banner: unityBannerPlacement,
            interstitial: unityInterstitialPlacement,
            rewarded: unityRewardedPlacement
          }
        }
      }
    }
  }
};
