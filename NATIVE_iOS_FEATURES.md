# Phase 14: Mobile Native Features - iOS Implementation

## Overview

Extend ViralVine mobile app with native iOS capabilities including push notifications (APNs), camera integration, in-app purchases (StoreKit 2), biometric authentication, and background processing.

---

## Part 1: Push Notifications with Apple Push Notification Service (APNs)

### Setup

#### Step 1: Generate APNs Certificate in Apple Developer Portal

```bash
# 1. Go to https://developer.apple.com/account/
# 2. Certificates, Identifiers & Profiles → Identifiers
# 3. Select App ID → Capabilities → Push Notifications → Configure
# 4. Create new APNs Authentication Key (p8 file) - recommended over certificates
# 5. Download .p8 file, keep securely

# Store securely in backend (encrypted environment variables)
APPLE_PUSH_KEY_ID=ABCD1234EF
APPLE_TEAM_ID=ABCDEF1234
APPLE_PUSH_KEY_FILE=path/to/AuthKey_ABCD1234EF.p8
```

#### Step 2: Configure in Expo app.json

```json
{
  "app": {
    "name": "ViralVine",
    "slug": "viralvine",
    "ios": {
      "bundleIdentifier": "com.viralvine.app",
      "buildNumber": "1",
      "infoPlist": {
        "UIBackgroundModes": ["remote-notification"],
        "NSUserNotificationAlertOption": true
      },
      "usesAppleSignIn": true,
      "usesNonExemptEncryption": false
    }
  }
}
```

#### Step 3: Request User Permission

```typescript
// app/notifications-permission.tsx
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export async function requestNotificationPermission() {
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
        allowCriticalAlerts: true,
      },
    });
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    console.warn('Failed to get push token for push notification!');
    return;
  }

  // Get device token
  const token = (await Notifications.getExpoPushTokenAsync()).data;
  console.log('Push token:', token);

  // Send to backend to store for this user
  await sendTokenToBackend(token);

  // For production: Also get native APNs token
  if (Platform.OS === 'ios') {
    const nativeToken = await getAPNsToken();
    console.log('APNs token:', nativeToken);
  }
}

// Get native APNs token (iOS specific)
async function getAPNsToken() {
  // This requires native code; use react-native-device-check or similar
  // For now, Expo handles this automatically
  return null;
}
```

#### Step 4: Handle Notification Events

```typescript
// hooks/useNotifications.ts
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { useRouter } from 'expo-router';

export function useNotificationHandler() {
  const router = useRouter();

  useEffect(() => {
    // Set notification handler
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification.request.content.data;

        console.log('Notification received:', data);

        return {
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        };
      },
    });

    // Listen for notification when app is in foreground
    const foregroundSubscription = Notifications.addNotificationReceivedListener(
      (notification) => {
        console.log('Foreground notification:', notification);
        // Update app state, show banner, etc.
      }
    );

    // Listen for notification when app is backgrounded or closed
    const responseSubscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;

        // Navigate based on notification type
        if (data.type === 'post' && data.postId) {
          router.push(`/posts/${data.postId}`);
        } else if (data.type === 'message' && data.userId) {
          router.push(`/messages/${data.userId}`);
        } else if (data.type === 'campaign' && data.campaignId) {
          router.push(`/campaigns/${data.campaignId}`);
        }
      }
    );

    return () => {
      foregroundSubscription.remove();
      responseSubscription.remove();
    };
  }, [router]);
}
```

#### Step 5: Send Notifications from Backend

```typescript
// backend/notifications/apns.ts
import apn from 'apn';

interface APNsConfig {
  keyFilePath: string;
  keyId: string;
  teamId: string;
  bundleId: string;
  production: boolean;
}

export class APNsNotificationService {
  private provider: apn.Provider;

  constructor(config: APNsConfig) {
    this.provider = new apn.Provider({
      key: config.keyFilePath,
      keyId: config.keyId,
      teamId: config.teamId,
      production: config.production,
    });
  }

  async sendNotification(
    deviceToken: string,
    options: {
      title: string;
      body: string;
      badge?: number;
      sound?: string;
      customData?: Record<string, any>;
    }
  ) {
    const notification = new apn.Notification({
      alert: {
        title: options.title,
        body: options.body,
      },
      badge: options.badge || 0,
      sound: options.sound || 'default',
      payload: options.customData || {},
      priority: 10,
      mutableContent: true,
      topic: process.env.APPLE_BUNDLE_ID, // Important for APNs
    });

    const result = await this.provider.send(notification, [deviceToken]);

    console.log('APNs send result:', result);
    return result;
  }

  async sendBatchNotifications(
    deviceTokens: string[],
    options: {
      title: string;
      body: string;
      badge?: number;
      customData?: Record<string, any>;
    }
  ) {
    const notification = new apn.Notification({
      alert: {
        title: options.title,
        body: options.body,
      },
      badge: options.badge || 0,
      payload: options.customData || {},
      priority: 10,
    });

    const results = await this.provider.send(notification, deviceTokens);
    return results;
  }

  async sendCriticalAlert(
    deviceToken: string,
    options: {
      title: string;
      body: string;
      sound: string; // Required for critical alerts
      customData?: Record<string, any>;
    }
  ) {
    // Critical alerts bypass Do Not Disturb
    const notification = new apn.Notification({
      alert: {
        title: options.title,
        body: options.body,
        sound: options.sound,
      },
      payload: options.customData,
      priority: 10,
      mutableContent: true,
      interruptionLevel: 'critical',
    });

    return this.provider.send(notification, [deviceToken]);
  }
}
```

---

## Part 2: Camera Integration

### Photo/Video Capture

```typescript
// hooks/useCamera.ts
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import { useState } from 'react';

export function useCamera() {
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<string | null>(null);

  async function requestPermissions() {
    const cameraPermission = await ImagePicker.requestCameraPermissionsAsync();
    const mediaLibraryPermission = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (cameraPermission.status !== 'granted' || mediaLibraryPermission.status !== 'granted') {
      alert('Camera and media library permissions are required');
      return false;
    }

    return true;
  }

  async function takePhoto() {
    const hasPermission = await requestPermissions();
    if (!hasPermission) return;

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (!result.canceled) {
      setSelectedImage(result.assets[0].uri);
      return result.assets[0];
    }
  }

  async function recordVideo() {
    const hasPermission = await requestPermissions();
    if (!hasPermission) return;

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      allowsEditing: true,
      maxDuration: 60, // 60 seconds max
      quality: ImagePicker.VideoExportPreset.MediumQuality,
    });

    if (!result.canceled) {
      setSelectedVideo(result.assets[0].uri);
      return result.assets[0];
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

  async function compressImage(uri: string) {
    // Compress image before upload
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.6, // Compress to 60% quality
    });

    return result.cancelled ? uri : result.assets[0].uri;
  }

  return {
    selectedImage,
    selectedVideo,
    takePhoto,
    recordVideo,
    pickFromGallery,
    compressImage,
    setSelectedImage,
    setSelectedVideo,
  };
}
```

### Image Upload Component

```typescript
// components/ImageUploadForm.tsx
import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Text,
  Image,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useCamera } from '@/hooks/useCamera';
import { useCreatePost } from '@/hooks/useCreatePost';

export function ImageUploadForm({ campaignId }: { campaignId: string }) {
  const { selectedImage, takePhoto, pickFromGallery } = useCamera();
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const { createPost } = useCreatePost();

  async function handlePublish() {
    if (!selectedImage || !caption.trim()) {
      Alert.alert('Error', 'Please add caption and select image');
      return;
    }

    setUploading(true);

    // Create FormData for multipart upload
    const formData = new FormData();
    formData.append('file', {
      uri: selectedImage,
      type: 'image/jpeg',
      name: `post-${Date.now()}.jpg`,
    } as any);

    try {
      // Upload image to CDN
      const uploadResponse = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/upload`,
        {
          method: 'POST',
          body: formData,
          headers: {
            Authorization: `Bearer ${await getToken()}`,
          },
        }
      );

      const { imageUrl } = await uploadResponse.json();

      // Create post with image URL
      await createPost({
        title: caption.split('\n')[0], // First line as title
        content: caption,
        campaignId,
        imageUrl,
      });

      Alert.alert('Success', 'Post published!');
      setCaption('');
    } catch (error) {
      Alert.alert('Error', 'Failed to upload image');
      console.error(error);
    } finally {
      setUploading(false);
    }
  }

  return (
    <View style={styles.container}>
      {selectedImage && (
        <Image source={{ uri: selectedImage }} style={styles.preview} />
      )}

      <View style={styles.buttons}>
        <TouchableOpacity style={styles.button} onPress={takePhoto}>
          <Text style={styles.buttonText}>📷 Take Photo</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.button} onPress={pickFromGallery}>
          <Text style={styles.buttonText}>🖼️ Pick from Gallery</Text>
        </TouchableOpacity>
      </View>

      {uploading && <ActivityIndicator size="large" color="#0066cc" />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  preview: {
    width: '100%',
    height: 300,
    borderRadius: 8,
    marginBottom: 16,
  },
  buttons: {
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    flex: 1,
    backgroundColor: '#0066cc',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: {
    color: '#fff',
    fontWeight: 'bold',
  },
});
```

---

## Part 3: Biometric Authentication

### Face ID / Touch ID

```typescript
// hooks/useBiometric.ts
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import { useState, useEffect } from 'react';

export function useBiometric() {
  const [isBiometricAvailable, setIsBiometricAvailable] = useState(false);
  const [biometricType, setBiometricType] = useState<string | null>(null);

  useEffect(() => {
    checkBiometricAvailability();
  }, []);

  async function checkBiometricAvailability() {
    const compatible = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();

    if (compatible && enrolled) {
      setIsBiometricAvailable(true);

      // Check which type of biometric
      const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
      if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
        setBiometricType('Face ID');
      } else if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
        setBiometricType('Touch ID');
      }
    }
  }

  async function authenticate() {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        reason: 'Authenticate to access your ViralVine account',
        fallbackLabel: 'Enter your passcode',
        disableDeviceFallback: false,
      });

      return result.success;
    } catch (error) {
      console.error('Biometric authentication failed:', error);
      return false;
    }
  }

  async function enableBiometricLogin() {
    const authenticated = await authenticate();
    if (!authenticated) return false;

    // Store flag for biometric login
    await SecureStore.setItemAsync('biometric_enabled', 'true');
    return true;
  }

  async function disableBiometricLogin() {
    await SecureStore.deleteItemAsync('biometric_enabled');
  }

  async function isBiometricLoginEnabled() {
    const enabled = await SecureStore.getItemAsync('biometric_enabled');
    return enabled === 'true';
  }

  return {
    isBiometricAvailable,
    biometricType,
    authenticate,
    enableBiometricLogin,
    disableBiometricLogin,
    isBiometricLoginEnabled,
  };
}
```

#### Auto-Login with Biometric

```typescript
// app/(auth)/login.tsx
import { useEffect, useState } from 'react';
import { useBiometric } from '@/hooks/useBiometric';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'expo-router';

export default function LoginScreen() {
  const { signIn, isSignedIn } = useAuth();
  const { authenticate, isBiometricLoginEnabled } = useBiometric();
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Try biometric login on app start
    attemptBiometricLogin();
  }, []);

  async function attemptBiometricLogin() {
    try {
      const isBioEnabled = await isBiometricLoginEnabled();
      if (!isBioEnabled) return;

      setLoading(true);
      const authenticated = await authenticate();

      if (authenticated) {
        // Retrieve stored credentials and sign in
        const token = await SecureStore.getItemAsync('auth_token');
        if (token) {
          await signIn(token);
        }
      }
    } catch (error) {
      console.error('Biometric login failed:', error);
    } finally {
      setLoading(false);
    }
  }

  return (
    // Login form component
    <View>
      {/* Login form */}
    </View>
  );
}
```

---

## Part 4: Background Tasks & App Refresh

### Background App Refresh

```typescript
// services/backgroundTasks.ts
import * as BackgroundFetch from 'expo-background-fetch';
import * as TaskManager from 'expo-task-manager';

const BACKGROUND_FETCH_TASK = 'background-fetch-notifications';

// Define the background task
TaskManager.defineTask(BACKGROUND_FETCH_TASK, async () => {
  try {
    // Fetch new notifications
    const response = await fetch(
      `${process.env.EXPO_PUBLIC_API_URL}/notifications/unread`,
      {
        headers: {
          Authorization: `Bearer ${await getStoredToken()}`,
        },
      }
    );

    const { notifications } = await response.json();

    // Update badge count
    if (notifications.length > 0) {
      Notifications.setBadgeCountAsync(notifications.length);
    }

    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch (error) {
    console.error('Background fetch failed:', error);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

export async function registerBackgroundFetchAsync() {
  try {
    await BackgroundFetch.registerTaskAsync(BACKGROUND_FETCH_TASK, {
      minimumInterval: 60 * 15, // 15 minutes
      stopOnTerminate: false,
      startOnBoot: true,
    });

    console.log('Background fetch task registered');
  } catch (err) {
    console.log('registerBackgroundFetchAsync failed:', err);
  }
}

export async function unregisterBackgroundFetchAsync() {
  try {
    await BackgroundFetch.unregisterTaskAsync(BACKGROUND_FETCH_TASK);
    console.log('Background fetch task unregistered');
  } catch (err) {
    console.log('unregisterBackgroundFetchAsync failed:', err);
  }
}
```

---

## Part 5: Deep Linking & Universal Links

### Setup Deep Links

```json
{
  "app": {
    "ios": {
      "associatedDomains": ["applinks:viralvine.io", "applinks:*.viralvine.io"],
      "infoPlist": {
        "NSBonjourServices": ["_viralvine._tcp"]
      }
    },
    "scheme": ["viralvine"]
  },
  "plugins": [
    [
      "expo-router",
      {
        "origin": "https://viralvine.io"
      }
    ]
  ]
}
```

### Handle Deep Links

```typescript
// app/_layout.tsx
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { Linking } from 'react-native';

export default function RootLayout() {
  const router = useRouter();

  useEffect(() => {
    // Handle URL from deep links, notifications, Siri Shortcuts
    const handleDeepLink = ({ url }: { url: string }) => {
      const route = url.replace(/.*?:\/\//g, '');
      const routeName = route.split('/')[0];
      const params = route.split('/').slice(1);

      // Navigate to appropriate screen
      if (routeName === 'post' && params[0]) {
        router.push(`/posts/${params[0]}`);
      } else if (routeName === 'user' && params[0]) {
        router.push(`/profile/${params[0]}`);
      } else if (routeName === 'campaign' && params[0]) {
        router.push(`/campaigns/${params[0]}`);
      }
    };

    const subscription = Linking.addEventListener('url', handleDeepLink);

    // Check for initial deep link on app launch
    Linking.getInitialURL().then((url) => {
      if (url != null) {
        handleDeepLink({ url });
      }
    });

    return () => subscription.remove();
  }, [router]);

  return (
    // Root navigation
    <RootNavigator />
  );
}
```

---

## Part 6: Document & File Handling

### Download & Share Files

```typescript
// hooks/useFileShare.ts
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export function useFileShare() {
  async function downloadAndShare(url: string, filename: string) {
    try {
      const fileUri = `${FileSystem.cacheDirectory}${filename}`;

      // Download file
      const downloadResult = await FileSystem.downloadAsync(url, fileUri);

      // Share file
      await Sharing.shareAsync(downloadResult.uri, {
        mimeType: 'application/*',
        dialogTitle: `Share ${filename}`,
      });
    } catch (error) {
      console.error('Failed to share file:', error);
      throw error;
    }
  }

  async function saveToGallery(url: string) {
    try {
      const fileName = url.split('/').pop() || `image-${Date.now()}`;
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;

      // Download to cache
      await FileSystem.downloadAsync(url, fileUri);

      // Save to photo library
      await MediaLibrary.saveToLibraryAsync(fileUri);

      return true;
    } catch (error) {
      console.error('Failed to save to gallery:', error);
      return false;
    }
  }

  async function createAndShareReport(data: any, title: string) {
    try {
      const csvContent = convertToCSV(data);
      const fileUri = `${FileSystem.cacheDirectory}report_${Date.now()}.csv`;

      await FileSystem.writeAsStringAsync(fileUri, csvContent);

      await Sharing.shareAsync(fileUri, {
        mimeType: 'text/csv',
        dialogTitle: `Share ${title}`,
      });
    } catch (error) {
      console.error('Failed to create and share report:', error);
    }
  }

  return {
    downloadAndShare,
    saveToGallery,
    createAndShareReport,
  };
}
```

---

Related: [NATIVE_ANDROID_FEATURES.md](NATIVE_ANDROID_FEATURES.md), [OFFLINE_FIRST_ARCHITECTURE.md](OFFLINE_FIRST_ARCHITECTURE.md), [NOTIFICATIONS_SYSTEM.md](NOTIFICATIONS_SYSTEM.md)
