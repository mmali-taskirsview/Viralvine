# Phase 14: Unified Notifications System (FCM + APNs)

## Overview

Cross-platform notification system with APNs (iOS) and FCM (Android), backend delivery service, notification tracking, user preferences, and rich notification support.

---

## Part 1: Backend Notification Service

### Notification Queue & Storage

```typescript
// backend/notifications/schema.ts
import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity('notifications')
@Index(['user_id', 'created_at'])
@Index(['user_id', 'read_at'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @Column('varchar')
  type: 'post_liked' | 'comment' | 'follow' | 'message' | 'campaign';

  @Column('varchar')
  title: string;

  @Column('text')
  body: string;

  @Column('jsonb', { nullable: true })
  data: {
    entityId?: string;
    entityType?: string;
    [key: string]: any;
  };

  @Column('varchar', { nullable: true })
  imageUrl?: string;

  @Column('timestamp', { default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column('timestamp', { nullable: true })
  readAt?: Date;

  @Column('boolean', { default: false })
  delivered: boolean;

  @Column('timestamp', { nullable: true })
  deliveredAt?: Date;

  @Column('varchar', { nullable: true })
  deliveryChannel?: 'apns' | 'fcm' | 'email';

  @Column('text', { nullable: true })
  deliveryError?: string;
}

@Entity('device_tokens')
@Index(['user_id', 'platform', 'is_active'])
export class DeviceToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @Column('text')
  token: string; // APNs or FCM token

  @Column('varchar')
  platform: 'ios' | 'android';

  @Column('varchar')
  appVersion: string;

  @Column('boolean', { default: true })
  isActive: boolean;

  @Column('timestamp', { default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column('timestamp')
  lastUsedAt: Date;

  @Column('varchar', { nullable: true })
  deviceModel?: string;

  @Column('varchar', { nullable: true })
  osVersion?: string;
}

@Entity('notification_preferences')
export class NotificationPreferences {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { unique: true })
  userId: string;

  @Column('boolean', { default: true })
  pushEnabled: boolean;

  @Column('boolean', { default: true })
  postLikedEnabled: boolean;

  @Column('boolean', { default: true })
  commentNotificationEnabled: boolean;

  @Column('boolean', { default: true })
  followNotificationEnabled: boolean;

  @Column('boolean', { default: true })
  messageNotificationEnabled: boolean;

  @Column('boolean', { default: true })
  campaignNotificationEnabled: boolean;

  @Column('varchar', { default: 'all' })
  quietHoursStart?: string; // HH:MM format

  @Column('varchar', { default: 'all' })
  quietHoursEnd?: string; // HH:MM format

  @Column('timestamp', { default: () => 'CURRENT_TIMESTAMP' })
  updatedAt: Date;
}
```

### Notification Service

```typescript
// backend/notifications/service.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification, DeviceToken, NotificationPreferences } from './schema';
import { APNsNotificationService } from './apns';
import { FCMNotificationService } from './fcm';
import * as Bull from 'bull';

@Injectable()
export class NotificationService {
  private notificationQueue: Bull.Queue;

  constructor(
    @InjectRepository(Notification)
    private notificationRepo: Repository<Notification>,
    @InjectRepository(DeviceToken)
    private deviceTokenRepo: Repository<DeviceToken>,
    @InjectRepository(NotificationPreferences)
    private preferencesRepo: Repository<NotificationPreferences>,
    private apnsService: APNsNotificationService,
    private fcmService: FCMNotificationService,
  ) {
    // Initialize queue for async processing
    this.notificationQueue = new Bull('notifications', {
      redis: { host: 'localhost', port: 6379 },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
      },
    });

    this.setupQueueProcessors();
  }

  private setupQueueProcessors() {
    // Process notification delivery
    this.notificationQueue.process('send', async (job) => {
      return await this.processNotification(job.data);
    });

    // Log completion
    this.notificationQueue.on('completed', (job) => {
      console.log(`Notification ${job.data.id} delivered successfully`);
    });

    // Log failures
    this.notificationQueue.on('failed', (job, err) => {
      console.error(`Notification ${job.data.id} delivery failed:`, err.message);
    });
  }

  async sendNotification(
    userId: string,
    options: {
      type: string;
      title: string;
      body: string;
      data?: any;
      imageUrl?: string;
    }
  ) {
    // 1. Check user preferences
    const preferences = await this.getNotificationPreferences(userId);
    if (!preferences.pushEnabled) {
      console.log(`Push notifications disabled for user ${userId}`);
      return;
    }

    // 2. Check quiet hours
    if (this.isWithinQuietHours(preferences)) {
      console.log(`Within quiet hours for user ${userId}`);
      // Could queue for later delivery
    }

    // 3. Create notification record
    const notification = await this.notificationRepo.save({
      userId,
      type: options.type,
      title: options.title,
      body: options.body,
      data: options.data,
      imageUrl: options.imageUrl,
    });

    // 4. Queue for delivery
    await this.notificationQueue.add('send', {
      id: notification.id,
      userId,
      ...options,
    });

    return notification;
  }

  private async processNotification(data: any) {
    const { id, userId, title, body, type, imageUrl } = data;

    try {
      // Get user's active device tokens
      const deviceTokens = await this.deviceTokenRepo.find({
        where: { userId, isActive: true },
      });

      if (!deviceTokens.length) {
        console.log(`No active device tokens for user ${userId}`);
        return;
      }

      // Split by platform
      const iosTokens = deviceTokens
        .filter((t) => t.platform === 'ios')
        .map((t) => t.token);

      const androidTokens = deviceTokens
        .filter((t) => t.platform === 'android')
        .map((t) => t.token);

      // Send to each platform
      const results = await Promise.allSettled([
        iosTokens.length > 0
          ? this.sendViaAPNs(id, iosTokens, { title, body, imageUrl, data })
          : Promise.resolve(null),
        androidTokens.length > 0
          ? this.sendViaFCM(id, androidTokens, { title, body, imageUrl, data })
          : Promise.resolve(null),
      ]);

      // Update notification status
      await this.notificationRepo.update(id, {
        delivered: true,
        deliveredAt: new Date(),
      });

      return results;
    } catch (error) {
      console.error(`Failed to process notification ${id}:`, error);

      // Update error status
      await this.notificationRepo.update(id, {
        deliveryError: error.message,
      });

      throw error; // Trigger retry
    }
  }

  private async sendViaAPNs(
    notificationId: string,
    deviceTokens: string[],
    options: any
  ) {
    try {
      const result = await this.apnsService.sendBatchNotifications(
        deviceTokens,
        {
          title: options.title,
          body: options.body,
          badge: 1,
          customData: {
            notificationId,
            ...options.data,
          },
        }
      );

      // Handle failed tokens (e.g., expired)
      result.sent?.forEach((token: string) => {
        console.log(`APNs delivered to ${token.substring(0, 10)}...`);
      });

      result.failure?.forEach((token: string) => {
        console.error(`APNs failed for ${token.substring(0, 10)}...`);
        // Mark token as inactive
        this.deviceTokenRepo.update(
          { token },
          { isActive: false }
        );
      });

      return result;
    } catch (error) {
      console.error('APNs batch send failed:', error);
      throw error;
    }
  }

  private async sendViaFCM(
    notificationId: string,
    deviceTokens: string[],
    options: any
  ) {
    try {
      const result = await this.fcmService.sendMulticast({
        tokens: deviceTokens,
        notification: {
          title: options.title,
          body: options.body,
        },
        data: {
          notificationId,
          ...options.data,
        },
      });

      // Handle failed tokens
      result.failureCount > 0 && result.responses.forEach((response, index) => {
        if (!response.success) {
          console.error(`FCM failed for token ${index}:`, response.error);

          if (
            response.error?.code === 'messaging/invalid-registration-token' ||
            response.error?.code === 'messaging/registration-token-not-registered'
          ) {
            this.deviceTokenRepo.update(
              { token: deviceTokens[index] },
              { isActive: false }
            );
          }
        }
      });

      return result;
    } catch (error) {
      console.error('FCM multicast send failed:', error);
      throw error;
    }
  }

  async getNotificationPreferences(userId: string) {
    let preferences = await this.preferencesRepo.findOne({ userId });

    if (!preferences) {
      preferences = await this.preferencesRepo.save({
        userId,
      });
    }

    return preferences;
  }

  private isWithinQuietHours(preferences: NotificationPreferences): boolean {
    if (!preferences.quietHoursStart || !preferences.quietHoursEnd) {
      return false;
    }

    const now = new Date();
    const currentTime = `${now.getHours().toString().padStart(2, '0')}:${now
      .getMinutes()
      .toString()
      .padStart(2, '0')}`;

    return currentTime >= preferences.quietHoursStart && currentTime <= preferences.quietHoursEnd;
  }

  async registerDeviceToken(
    userId: string,
    token: string,
    platform: 'ios' | 'android',
    metadata: { version: string; model?: string; osVersion?: string }
  ) {
    // Check if token already exists
    const existing = await this.deviceTokenRepo.findOne({ token });

    if (existing) {
      // Update existing token
      await this.deviceTokenRepo.update(existing.id, {
        userId,
        platform,
        appVersion: metadata.version,
        isActive: true,
        lastUsedAt: new Date(),
        deviceModel: metadata.model,
        osVersion: metadata.osVersion,
      });

      return existing;
    }

    // Create new device token
    return await this.deviceTokenRepo.save({
      userId,
      token,
      platform,
      appVersion: metadata.version,
      deviceModel: metadata.model,
      osVersion: metadata.osVersion,
    });
  }

  async getUserNotifications(
    userId: string,
    limit: number = 20,
    offset: number = 0
  ) {
    const [notifications, total] = await this.notificationRepo.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    return { notifications, total };
  }

  async markAsRead(notificationId: string) {
    return await this.notificationRepo.update(notificationId, {
      readAt: new Date(),
    });
  }

  async updatePreferences(
    userId: string,
    preferences: Partial<NotificationPreferences>
  ) {
    return await this.preferencesRepo.update({ userId }, preferences);
  }
}
```

---

## Part 2: Mobile Notification Integration

### Unified Notification Handler

```typescript
// services/notificationManager.ts
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

export class NotificationManager {
  static async initialize() {
    // Request permissions
    await this.requestPermissions();

    // Register device token
    await this.registerDeviceToken();

    // Setup notification handlers
    this.setupNotificationHandlers();
  }

  private static async requestPermissions() {
    if (!Device.isDevice) {
      console.log('Notifications only work on physical devices');
      return;
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
          allowCriticalAlerts: true,
          allowProvisional: true,
        },
      });

      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.warn('Notification permissions not granted');
    }
  }

  private static async registerDeviceToken() {
    try {
      const token = (await Notifications.getExpoPushTokenAsync()).data;

      // Get native APNs token (iOS) or FCM token (Android)
      let nativeToken: string | undefined;

      if (Platform.OS === 'ios') {
        nativeToken = await this.getAPNsToken();
      } else {
        nativeToken = await this.getFCMToken();
      }

      // Send to backend
      await this.sendTokenToBackend({
        token,
        nativeToken,
        platform: Platform.OS as 'ios' | 'android',
      });

      console.log('Device token registered:', token);
    } catch (error) {
      console.error('Failed to register device token:', error);
    }
  }

  private static async getAPNsToken(): Promise<string | undefined> {
    // Use react-native-device-check or similar for native APNs token
    return undefined; // Placeholder
  }

  private static async getFCMToken(): Promise<string | undefined> {
    try {
      const messaging = require('@react-native-firebase/messaging').default;
      return await messaging().getToken();
    } catch {
      return undefined;
    }
  }

  private static async sendTokenToBackend(data: {
    token: string;
    nativeToken?: string;
    platform: 'ios' | 'android';
  }) {
    try {
      const authToken = await AsyncStorage.getItem('auth_token');

      await fetch(
        `${process.env.EXPO_PUBLIC_API_URL}/notifications/register-device`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            token: data.nativeToken || data.token,
            platform: data.platform,
            version: Constants.expoConfig?.version,
            model: Device.modelName,
            osVersion: Device.osVersion,
          }),
        }
      );
    } catch (error) {
      console.error('Failed to send token to backend:', error);
    }
  }

  private static setupNotificationHandlers() {
    // Set notification handler
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification.request.content.data;

        return {
          shouldShowAlert: true,
          shouldPlaySound: data.sound !== 'silent',
          shouldSetBadge: true,
        };
      },
    });

    // Handle foreground notifications
    Notifications.addNotificationReceivedListener((notification) => {
      console.log('Notification received:', notification);
      // Could trigger app state changes or badge updates
    });

    // Handle notification taps
    Notifications.addNotificationResponseReceivedListener((response) => {
      console.log('Notification tapped:', response);
      this.handleNotificationTap(response.notification.request.content.data);
    });
  }

  private static handleNotificationTap(data: any) {
    const router = require('expo-router').useRouter();

    switch (data.type) {
      case 'post_liked':
        router.push(`/posts/${data.entityId}`);
        break;

      case 'comment':
        router.push(`/posts/${data.entityId}#comments`);
        break;

      case 'follow':
        router.push(`/profile/${data.entityId}`);
        break;

      case 'message':
        router.push(`/messages/${data.entityId}`);
        break;

      case 'campaign':
        router.push(`/campaigns/${data.entityId}`);
        break;

      default:
        router.push('/home');
    }
  }
}
```

---

## Part 3: Notification Types & Templates

### Notification Factory

```typescript
// backend/notifications/templates.ts
export class NotificationTemplates {
  static postLiked(userName: string, postTitle: string) {
    return {
      title: 'Like',
      body: `${userName} liked "${postTitle}"`,
      type: 'post_liked',
    };
  }

  static newComment(userName: string, postTitle: string) {
    return {
      title: 'New Comment',
      body: `${userName} commented on "${postTitle}"`,
      type: 'comment',
    };
  }

  static newFollower(userName: string, followerCount: number) {
    return {
      title: 'New Follower',
      body: `${userName} followed you. You now have ${followerCount} followers.`,
      type: 'follow',
    };
  }

  static campaignUpdate(campaignName: string) {
    return {
      title: 'Campaign Update',
      body: `Your campaign "${campaignName}" has new activity`,
      type: 'campaign',
    };
  }

  static newMessage(fromUser: string, messagePreview: string) {
    return {
      title: 'New Message',
      body: `${fromUser}: ${messagePreview}`,
      type: 'message',
    };
  }

  static achievement(title: string, description: string) {
    return {
      title: '🏆 Achievement Unlocked',
      body: `${title} - ${description}`,
      type: 'milestone',
    };
  }
}
```

---

## Part 4: Notification Tracking & Analytics

### Tracking Service

```typescript
// backend/notifications/tracking.ts
export interface NotificationMetrics {
  sent: number;
  delivered: number;
  failed: number;
  bounced: number;
  deliveryRate: number;
  failureRate: number;
}

@Injectable()
export class NotificationTrackingService {
  async trackEvent(
    notificationId: string,
    event: 'sent' | 'delivered' | 'failed' | 'read' | 'clicked',
    metadata?: any
  ) {
    // Store in analytics database
    await this.analyticsDb.insert('notification_events', {
      notificationId,
      event,
      timestamp: new Date(),
      metadata,
    });

    // Update metrics cache (Redis)
    const metrics = `notifications:metrics`;
    await this.redis.hincrby(metrics, event, 1);
  }

  async getNotificationMetrics(periodDays: number = 7) {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - periodDays);

    const metrics = await this.analyticsDb.query(`
      SELECT
        COUNT(*) as total_sent,
        SUM(CASE WHEN event = 'delivered' THEN 1 ELSE 0 END) as delivered,
        SUM(CASE WHEN event = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN event = 'read' THEN 1 ELSE 0 END) as read,
        SUM(CASE WHEN event = 'clicked' THEN 1 ELSE 0 END) as clicked
      FROM notification_events
      WHERE timestamp > $1
    `, [startDate]);

    const { total_sent, delivered, failed, read, clicked } = metrics[0];

    return {
      sent: total_sent,
      delivered,
      failed,
      read,
      clicked,
      deliveryRate: ((delivered / total_sent) * 100).toFixed(2),
      clickRate: ((clicked / delivered) * 100).toFixed(2),
    };
  }
}
```

---

## Part 5: Notification Settings UI

### Notification Preferences Screen

```typescript
// app/(app)/settings/notifications.tsx
import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  Switch,
  TouchableOpacity,
} from 'react-native';
import { useNotificationPreferences } from '@/hooks/useNotificationPreferences';

export default function NotificationSettingsScreen() {
  const { preferences, updatePreferences, loading } = useNotificationPreferences();
  const [localPrefs, setLocalPrefs] = useState(preferences);

  useEffect(() => {
    setLocalPrefs(preferences);
  }, [preferences]);

  async function handleToggle(key: keyof typeof localPrefs, value: boolean) {
    const updated = { ...localPrefs, [key]: value };
    setLocalPrefs(updated);

    // Debounce API call (using lodash.debounce in production)
    setTimeout(() => {
      updatePreferences({ [key]: value });
    }, 500);
  }

  if (loading) {
    return <Text>Loading...</Text>;
  }

  return (
    <ScrollView style={styles.container}>
      <View style={styles.section}>
        <Text style={styles.title}>Push Notifications</Text>

        <View style={styles.row}>
          <Text style={styles.label}>All Notifications</Text>
          <Switch
            value={localPrefs.pushEnabled}
            onValueChange={(v) => handleToggle('pushEnabled', v)}
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.title}>Notification Types</Text>

        <View style={styles.row}>
          <Text style={styles.label}>Post Likes</Text>
          <Switch
            value={localPrefs.postLikedEnabled}
            onValueChange={(v) => handleToggle('postLikedEnabled', v)}
            disabled={!localPrefs.pushEnabled}
          />
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Comments</Text>
          <Switch
            value={localPrefs.commentNotificationEnabled}
            onValueChange={(v) => handleToggle('commentNotificationEnabled', v)}
            disabled={!localPrefs.pushEnabled}
          />
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>New Followers</Text>
          <Switch
            value={localPrefs.followNotificationEnabled}
            onValueChange={(v) => handleToggle('followNotificationEnabled', v)}
            disabled={!localPrefs.pushEnabled}
          />
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Messages</Text>
          <Switch
            value={localPrefs.messageNotificationEnabled}
            onValueChange={(v) => handleToggle('messageNotificationEnabled', v)}
            disabled={!localPrefs.pushEnabled}
          />
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Campaign Updates</Text>
          <Switch
            value={localPrefs.campaignNotificationEnabled}
            onValueChange={(v) => handleToggle('campaignNotificationEnabled', v)}
            disabled={!localPrefs.pushEnabled}
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.title}>Quiet Hours</Text>
        <Text style={styles.subtitle}>
          Notifications won't be sent during these hours
        </Text>

        <TouchableOpacity style={styles.timeButton}>
          <Text>Start: {localPrefs.quietHoursStart || 'All day'}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.timeButton}>
          <Text>End: {localPrefs.quietHoursEnd || 'All day'}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  section: {
    marginVertical: 16,
    paddingHorizontal: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 12,
    color: '#666',
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  label: {
    fontSize: 16,
  },
  timeButton: {
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#ddd',
  },
});
```

---

Related: [NATIVE_iOS_FEATURES.md](NATIVE_iOS_FEATURES.md), [NATIVE_ANDROID_FEATURES.md](NATIVE_ANDROID_FEATURES.md), [OFFLINE_FIRST_ARCHITECTURE.md](OFFLINE_FIRST_ARCHITECTURE.md)
