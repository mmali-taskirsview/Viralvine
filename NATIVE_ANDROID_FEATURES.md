# Phase 14: Mobile Native Features - Android Implementation

## Overview

Extend ViralVine Android app with native capabilities: push notifications (Firebase Cloud Messaging), camera integration, in-app purchases (Google Play Billing), biometric authentication, and background processing.

---

## Part 1: Push Notifications with Firebase Cloud Messaging (FCM)

### Setup in Firebase Console

```
1. Go to https://console.firebase.google.com/
2. Select ViralVine project
3. Messaging → Cloud Messaging tab
4. Copy Server API Key
5. Download google-services.json
6. Place in android/app/
```

### Add Dependencies

```gradle
// android/build.gradle
buildscript {
  repositories {
    google()
    mavenCentral()
  }
  dependencies {
    classpath 'com.google.gms:google-services:4.4.0'
  }
}

// android/app/build.gradle
dependencies {
  implementation 'com.google.firebase:firebase-messaging:23.2.1'
  implementation 'com.google.firebase:firebase-analytics:21.2.0'
}

apply plugin: 'com.google.gms.google-services'
```

### Update app.json for Expo

```json
{
  "app": {
    "name": "ViralVine",
    "slug": "viralvine",
    "android": {
      "package": "com.viralvine.app",
      "versionCode": 1,
      "adaptiveIcon": {
        "foregroundImage": "./assets/adaptive-icon.png",
        "backgroundColor": "#ffffff"
      },
      "googleServicesFile": "./google-services.json",
      "permissions": [
        "INTERNET",
        "RECEIVE_BOOT_COMPLETED",
        "POST_NOTIFICATIONS"
      ],
      "useNextNotificationsApi": true
    }
  },
  "plugins": [
    [
      "expo-notifications",
      {
        "icon": "./assets/notification-icon.png",
        "color": "#0066cc",
        "sounds": ["./assets/notification-sound.wav"]
      }
    ]
  ]
}
```

### Request Notification Permission

```typescript
// hooks/useAndroidNotifications.ts
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export async function requestAndroidNotificationPermission() {
  if (Platform.OS !== 'android') return;

  try {
    const { status } = await Notifications.requestPermissionsAsync({
      android: {
        channelId: 'default',
      },
    });

    if (status === 'granted') {
      // Create notification channels
      await createNotificationChannels();

      // Get FCM token
      const token = await getAndroidFCMToken();
      await sendTokenToBackend(token);
    }
  } catch (error) {
    console.error('Failed to get notification permission:', error);
  }
}

async function createNotificationChannels() {
  if (Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync('default', {
    name: 'Default',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#0066cc',
    sound: 'notification_sound',
  });

  // Critical channel for important notifications
  await Notifications.setNotificationChannelAsync('critical', {
    name: 'Critical Alerts',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500],
    lightColor: '#FF0000',
    bypassDnd: true,
  });

  // Messages channel for chat
  await Notifications.setNotificationChannelAsync('messages', {
    name: 'Messages',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lighColor: '#0066cc',
  });
}

async function getAndroidFCMToken() {
  // Use react-native-firebase for FCM token
  const messaging = require('@react-native-firebase/messaging').default;
  return await messaging().getToken();
}
```

### Handle FCM Notifications

```typescript
// hooks/useFCMNotifications.ts
import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';

export function useFCMNotificationHandler() {
  const router = useRouter();

  useEffect(() => {
    // Handle notification from FCM when app is in foreground
    const subscription = Notifications.addNotificationReceivedListener(
      (notification) => {
        const data = notification.request.content.data;
        console.log('FCM notification received:', data);

        // Show badge count
        if (data.badge) {
          Notifications.setBadgeCountAsync(parseInt(data.badge));
        }
      }
    );

    // Handle notification tap / interaction
    const responseSubscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;

        // Route based on notification type
        switch (data.type) {
          case 'post':
            router.push(`/posts/${data.postId}`);
            break;
          case 'message':
            router.push(`/messages/${data.userId}`);
            break;
          case 'campaign':
            router.push(`/campaigns/${data.campaignId}`);
            break;
          default:
            router.push('/home');
        }
      }
    );

    return () => {
      subscription.remove();
      responseSubscription.remove();
    };
  }, [router]);
}
```

### Send FCM from Backend

```typescript
// backend/notifications/fcm.ts
import admin from 'firebase-admin';

export class FCMNotificationService {
  constructor() {
    // Initialize Firebase Admin SDK
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        }),
      });
    }
  }

  async sendToDevice(
    deviceToken: string,
    options: {
      title: string;
      body: string;
      channelId?: string;
      customData?: Record<string, string>;
      badge?: number;
      sound?: string;
    }
  ) {
    const message = {
      notification: {
        title: options.title,
        body: options.body,
      },
      data: {
        ...options.customData,
        badge: options.badge?.toString() || '1',
        channelId: options.channelId || 'default',
      },
      android: {
        priority: 'high' as const,
        notification: {
          channelId: options.channelId || 'default',
          sound: options.sound || 'default',
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
        },
      },
      webpush: {
        headers: {
          TTL: '86400',
        },
      },
      token: deviceToken,
    };

    try {
      const response = await admin.messaging().send(message);
      console.log('FCM send successful:', response);
      return response;
    } catch (error) {
      console.error('Failed to send FCM notification:', error);
      throw error;
    }
  }

  async sendToTopic(
    topic: string,
    options: {
      title: string;
      body: string;
      customData?: Record<string, string>;
    }
  ) {
    const message = {
      notification: {
        title: options.title,
        body: options.body,
      },
      data: options.customData || {},
      topic,
    };

    return admin.messaging().send(message);
  }

  async subscribeToTopic(tokens: string[], topic: string) {
    return admin.messaging().subscribeToTopic(tokens, topic);
  }

  async unsubscribeFromTopic(tokens: string[], topic: string) {
    return admin.messaging().unsubscribeFromTopic(tokens, topic);
  }
}
```

---

## Part 2: Camera Integration on Android

### Request Permissions

```typescript
// hooks/useCameraAndroid.ts
import { useCameraPermissions, useMediaLibraryPermissions } from 'expo-image-picker';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';

export function useCameraAndroid() {
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [mediaPermission, requestMediaPermission] = useMediaLibraryPermissions();
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<string | null>(null);

  async function requestPermissions() {
    const cameraStatus = await requestCameraPermission();
    const mediaStatus = await requestMediaPermission();

    return cameraStatus?.granted && mediaStatus?.granted;
  }

  async function takePhoto() {
    const hasPermission = await requestPermissions();
    if (!hasPermission) return;

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
      base64: false,
    });

    if (!result.canceled) {
      const asset = result.assets[0];
      setSelectedImage(asset.uri);
      return asset;
    }
  }

  async function recordVideo() {
    const hasPermission = await requestPermissions();
    if (!hasPermission) return;

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      allowsEditing: true,
      maxDuration: 60, // 60 seconds
      quality: ImagePicker.VideoExportPreset.HighQuality,
    });

    if (!result.canceled) {
      const asset = result.assets[0];
      setSelectedVideo(asset.uri);
      return asset;
    }
  }

  async function pickFromGallery() {
    const hasPermission = await requestPermissions();
    if (!hasPermission) return;

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (!result.canceled) {
      const asset = result.assets[0];
      if (asset.type === 'image') {
        setSelectedImage(asset.uri);
      } else {
        setSelectedVideo(asset.uri);
      }
      return asset;
    }
  }

  return {
    selectedImage,
    selectedVideo,
    takePhoto,
    recordVideo,
    pickFromGallery,
    setSelectedImage,
    setSelectedVideo,
  };
}
```

---

## Part 3: Biometric Authentication on Android

### Face/Fingerprint Authentication

```typescript
// hooks/useBiometricAndroid.ts
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useState, useEffect } from 'react';

export function useBiometricAndroid() {
  const [isBiometricAvailable, setIsBiometricAvailable] = useState(false);
  const [biometricType, setBiometricType] = useState<string | null>(null);

  useEffect(() => {
    checkBiometricAvailability();
  }, []);

  async function checkBiometricAvailability() {
    try {
      const compatible = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();

      if (compatible && enrolled) {
        setIsBiometricAvailable(true);

        // Check biometric type
        const types = await LocalAuthentication.supportedAuthenticationTypesAsync();

        if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
          setBiometricType('Face Authentication');
        } else if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
          setBiometricType('Fingerprint');
        }
      }
    } catch (error) {
      console.error('Failed to check biometric availability:', error);
    }
  }

  async function authenticate() {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        reason: 'Authenticate to access your ViralVine account',
        fallbackLabel: 'Use PIN to authenticate',
        disableDeviceFallback: false,
      });

      return result.success;
    } catch (error) {
      console.error('Biometric authentication failed:', error);
      return false;
    }
  }

  async function enableBiometricLogin(token: string) {
    const authenticated = await authenticate();
    if (!authenticated) return false;

    try {
      // Store token securely
      await SecureStore.setItemAsync('auth_token', token);
      await SecureStore.setItemAsync('biometric_enabled', 'true');
      return true;
    } catch (error) {
      console.error('Failed to enable biometric login:', error);
      return false;
    }
  }

  async function isBiometricLoginEnabled() {
    try {
      const enabled = await SecureStore.getItemAsync('biometric_enabled');
      return enabled === 'true';
    } catch {
      return false;
    }
  }

  return {
    isBiometricAvailable,
    biometricType,
    authenticate,
    enableBiometricLogin,
    isBiometricLoginEnabled,
  };
}
```

---

## Part 4: In-App Purchases on Android (Google Play Billing)

### Setup Google Play Billing

```bash
npm install @react-native-google-play-billing/react-native-google-play-billing
```

### Configure Billing

```typescript
// services/googlePlayBilling.ts
import {
  BillingClient,
  SKUType,
} from '@react-native-google-play-billing/react-native-google-play-billing';

interface SkuDetails {
  id: string;
  price: string;
  title: string;
  description: string;
  priceAmountMicros: number;
  priceCurrencyCode: string;
}

export class GooglePlayBillingService {
  private billingClient: BillingClient | null = null;
  private skuDetails: Map<string, SkuDetails> = new Map();

  async initialize() {
    this.billingClient = new BillingClient();

    try {
      await this.billingClient.startConnection({
        onBillingSetupFinished: async (resultCode) => {
          if (resultCode === 0) { // BillingResponseCode.OK
            console.log('Billing client connected');
            await this.querySkuDetails();
          }
        },
        onBillingServiceDisconnected: () => {
          console.log('Billing service disconnected');
        },
      });
    } catch (error) {
      console.error('Failed to initialize billing:', error);
    }
  }

  async querySkuDetails() {
    try {
      const subscriptionSkus = [
        'premium_monthly',
        'premium_yearly',
        'creator_monthly',
      ];

      const response = await this.billingClient?.querySkuDetailsAsync({
        skusList: subscriptionSkus,
        type: SKUType.SUBS,
      });

      response?.skuDetailsList?.forEach((sku) => {
        this.skuDetails.set(sku.sku, {
          id: sku.sku,
          price: sku.price || '',
          title: sku.title || '',
          description: sku.description || '',
          priceAmountMicros: sku.priceAmountMicros || 0,
          priceCurrencyCode: sku.priceCurrencyCode || 'USD',
        });
      });
    } catch (error) {
      console.error('Failed to query SKU details:', error);
    }
  }

  async launchPurchaseFlow(skuId: string) {
    try {
      const skuDetails = this.skuDetails.get(skuId);
      if (!skuDetails) throw new Error(`SKU ${skuId} not found`);

      const result = await this.billingClient?.launchBillingFlow({
        skuDetails,
      });

      return result;
    } catch (error) {
      console.error('Failed to launch purchase flow:', error);
      throw error;
    }
  }

  async getPurchases() {
    try {
      const response = await this.billingClient?.queryPurchasesAsync({
        type: SKUType.SUBS,
      });

      return response?.purchasesList || [];
    } catch (error) {
      console.error('Failed to get purchases:', error);
      return [];
    }
  }

  async consumePurchase(purchaseToken: string) {
    try {
      await this.billingClient?.consumePurchaseAsync({
        purchaseToken,
      });
    } catch (error) {
      console.error('Failed to consume purchase:', error);
    }
  }
}
```

### Hook for In-App Purchases

```typescript
// hooks/useAndroidInAppPurchase.ts
import { useEffect, useState } from 'react';
import { GooglePlayBillingService } from '@/services/googlePlayBilling';

interface Purchase {
  id: string;
  price: string;
  title: string;
}

export function useAndroidInAppPurchase() {
  const [billingService, setBillingService] = useState<GooglePlayBillingService | null>(null);
  const [subscriptions, setSubscriptions] = useState<Purchase[]>([]);
  const [activePurchases, setActivePurchases] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    initializeBilling();
  }, []);

  async function initializeBilling() {
    try {
      const service = new GooglePlayBillingService();
      await service.initialize();
      setBillingService(service);

      // Fetch subscriptions
      await service.querySkuDetails();

      // Check for existing purchases
      const purchases = await service.getPurchases();
      setActivePurchases(purchases);
    } catch (error) {
      console.error('Failed to initialize billing:', error);
    } finally {
      setLoading(false);
    }
  }

  async function purchase(skuId: string) {
    try {
      if (!billingService) throw new Error('Billing service not initialized');

      const result = await billingService.launchPurchaseFlow(skuId);
      return result;
    } catch (error) {
      console.error('Purchase failed:', error);
      throw error;
    }
  }

  function isPremiumActive() {
    return activePurchases.some((p) => p.purchaseState === 'PurchasedState');
  }

  return {
    loading,
    subscriptions,
    activePurchases,
    purchase,
    isPremiumActive,
  };
}
```

---

## Part 5: Background Processing on Android

### WorkManager for Background Jobs

```bash
npm install react-native-background-job
```

### Scheduled Background Tasks

```typescript
// services/androidBackgroundJobs.ts
import BackgroundJob from 'react-native-background-job';

const JOB_NAME = 'fetchNotificationsJob';

// Define background task
const jobConfig = {
  jobKey: JOB_NAME,
  job: async () => {
    console.log('Background job executing...');

    try {
      // Fetch notifications
      const token = await getStoredToken();
      const response = await fetch(
        `${process.env.EXPO_PUBLIC_API_URL}/notifications/unread`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const { notifications, unreadCount } = await response.json();

      if (unreadCount > 0) {
        // Show notification
        await showBackgroundNotification(unreadCount, notifications[0]);

        // Update badge
        setBadgeCountAsync(unreadCount);
      }

      return BackgroundJob.BackgroundTaskType.ONE_TIME;
    } catch (error) {
      console.error('Background job failed:', error);
      return BackgroundJob.BackgroundTaskType.ONE_TIME;
    }
  },
};

export async function scheduleBackgroundNotificationCheck() {
  try {
    await BackgroundJob.register(jobConfig);

    // Schedule periodic task (every 15 minutes)
    await BackgroundJob.schedule({
      jobKey: JOB_NAME,
      period: 15 * 60 * 1000, // 15 minutes in milliseconds
      allowExecutionInForeground: false,
    });

    console.log('Background notification job scheduled');
  } catch (error) {
    console.error('Failed to schedule background job:', error);
  }
}

export async function cancelBackgroundJob() {
  try {
    await BackgroundJob.cancel({ jobKey: JOB_NAME });
    console.log('Background job canceled');
  } catch (error) {
    console.error('Failed to cancel background job:', error);
  }
}
```

---

## Part 6: Deep Linking on Android

### Configure Deep Links

```xml
<!-- android/app/src/main/AndroidManifest.xml -->
<activity
  android:name=".MainActivity"
  android:exported="true">
  <intent-filter>
    <action android:name="android.intent.action.MAIN" />
    <category android:name="android.intent.category.LAUNCHER" />
  </intent-filter>

  <!-- Deep links for custom scheme -->
  <intent-filter>
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="viralvine" />
  </intent-filter>

  <!-- Universal links for app links -->
  <intent-filter android:autoVerify="true">
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data
      android:scheme="https"
      android:host="viralvine.io"
      android:pathPrefix="/" />
  </intent-filter>
</activity>
```

### Handle Deep Links in Code

```typescript
// app/_layout.tsx (same as iOS, works cross-platform with Expo Router)
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { Linking } from 'react-native';

export default function RootLayout() {
  const router = useRouter();

  useEffect(() => {
    const handleDeepLink = ({ url }: { url: string }) => {
      const parts = url.replace(/.*?:\/\//g, '').split('/');
      const routeName = parts[0];
      const id = parts[1];

      if (routeName === 'post' && id) {
        router.push(`/posts/${id}`);
      } else if (routeName === 'user' && id) {
        router.push(`/profile/${id}`);
      }
    };

    const subscription = Linking.addEventListener('url', handleDeepLink);

    Linking.getInitialURL().then((url) => {
      if (url != null) {
        handleDeepLink({ url });
      }
    });

    return () => subscription.remove();
  }, [router]);

  return <RootNavigator />;
}
```

---

Related: [NATIVE_iOS_FEATURES.md](NATIVE_iOS_FEATURES.md), [NOTIFICATIONS_SYSTEM.md](NOTIFICATIONS_SYSTEM.md), [OFFLINE_FIRST_ARCHITECTURE.md](OFFLINE_FIRST_ARCHITECTURE.md)
