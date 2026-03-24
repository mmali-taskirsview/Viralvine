# Phase 14: Offline-First Architecture & Synchronization

## Overview

Implement offline-first mobile app with local-first data persistence, conflict-free sync, and seamless online/offline transitions using WatermelonDB and conflict-free replicated data types (CRDTs) concepts.

---

## Part 1: WatermelonDB Setup

### Installation

```bash
npm install @nozbe/watermelondb @nozbe/with-observables react-native-reanimated
npm install -D typescript

# iOS native dependencies
cd ios && pod install && cd ..

# Android native dependencies (handled by gradle)
```

### Database Schema

```typescript
// db/schema.ts
import { appSchema, tableSchema } from '@nozbe/watermelondb';

export const mySchema = appSchema({
  version: 1,
  tables: [
    tableSchema({
      name: 'users',
      columns: [
        { name: 'username', type: 'string', isIndexed: true },
        { name: 'email', type: 'string' },
        { name: 'avatar_url', type: 'string', isOptional: true },
        { name: 'bio', type: 'string', isOptional: true },
        { name: 'follower_count', type: 'number' },
        { name: 'following_count', type: 'number' },
        { name: 'is_verified', type: 'boolean' },
        { name: 'synced_at', type: 'number' }, // Timestamp for sync tracking
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ],
    }),
    tableSchema({
      name: 'posts',
      columns: [
        { name: 'title', type: 'string' },
        { name: 'content', type: 'string' },
        { name: 'image_url', type: 'string', isOptional: true },
        { name: 'video_url', type: 'string', isOptional: true },
        { name: 'author_id', type: 'string', isIndexed: true },
        { name: 'campaign_id', type: 'string', isOptional: true },
        { name: 'like_count', type: 'number' },
        { name: 'comment_count', type: 'number' },
        { name: 'is_liked_by_me', type: 'boolean' },
        { name: 'is_bookmarked_by_me', type: 'boolean' },
        { name: 'sync_status', type: 'string' }, // 'pending', 'in_progress', 'synced', 'error'
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ],
    }),
    tableSchema({
      name: 'comments',
      columns: [
        { name: 'post_id', type: 'string', isIndexed: true },
        { name: 'author_id', type: 'string', isIndexed: true },
        { name: 'content', type: 'string' },
        { name: 'like_count', type: 'number' },
        { name: 'is_liked_by_me', type: 'boolean' },
        { name: 'sync_status', type: 'string' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ],
    }),
    tableSchema({
      name: 'likes',
      columns: [
        { name: 'post_id', type: 'string', isIndexed: true },
        { name: 'user_id', type: 'string', isIndexed: true },
        { name: 'sync_status', type: 'string' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ],
    }),
    tableSchema({
      name: 'sync_log',
      columns: [
        { name: 'operation', type: 'string' }, // 'create', 'update', 'delete'
        { name: 'entity_type', type: 'string' }, // 'posts', 'comments', 'likes'
        { name: 'entity_id', type: 'string' },
        { name: 'local_version', type: 'number' },
        { name: 'remote_version', type: 'number', isOptional: true },
        { name: 'data', type: 'string' }, // JSON
        { name: 'status', type: 'string' }, // 'pending', 'synced', 'conflict'
        { name: 'conflict_data', type: 'string', isOptional: true }, // JSON for conflicts
        { name: 'created_at', type: 'number' },
        { name: 'synced_at', type: 'number', isOptional: true },
      ],
    }),
  ],
});
```

### Database Models

```typescript
// db/models.ts
import { Model } from '@nozbe/watermelondb';
import { field, text, relation, timestamp } from '@nozbe/watermelondb/decorators';

export class User extends Model {
  static table = 'users';

  @text('username') username!: string;
  @text('email') email!: string;
  @field('avatar_url') avatarUrl?: string;
  @field('bio') bio?: string;
  @field('follower_count') followerCount!: number;
  @field('following_count') followingCount!: number;
  @field('is_verified') isVerified!: boolean;
  @timestamp('synced_at') syncedAt!: number;
  @timestamp('created_at') createdAt!: number;
  @timestamp('updated_at') updatedAt!: number;
}

export class Post extends Model {
  static table = 'posts';

  @text('title') title!: string;
  @text('content') content!: string;
  @field('image_url') imageUrl?: string;
  @field('video_url') videoUrl?: string;
  @relation('users', 'author_id') author!: User;
  @field('campaign_id') campaignId?: string;
  @field('like_count') likeCount!: number;
  @field('comment_count') commentCount!: number;
  @field('is_liked_by_me') isLikedByMe!: boolean;
  @field('is_bookmarked_by_me') isBookmarkedByMe!: boolean;
  @field('sync_status') syncStatus!: 'pending' | 'in_progress' | 'synced' | 'error';
  @timestamp('created_at') createdAt!: number;
  @timestamp('updated_at') updatedAt!: number;

  async updateSyncStatus(status: string) {
    await this.update((post) => {
      post.syncStatus = status;
    });
  }
}

export class Comment extends Model {
  static table = 'comments';

  @relation('posts', 'post_id') post!: Post;
  @relation('users', 'author_id') author!: User;
  @text('content') content!: string;
  @field('like_count') likeCount!: number;
  @field('is_liked_by_me') isLikedByMe!: boolean;
  @field('sync_status') syncStatus!: 'pending' | 'in_progress' | 'synced' | 'error';
  @timestamp('created_at') createdAt!: number;
  @timestamp('updated_at') updatedAt!: number;
}

export class Like extends Model {
  static table = 'likes';

  @relation('posts', 'post_id') post!: Post;
  @relation('users', 'user_id') user!: User;
  @field('sync_status') syncStatus!: 'pending' | 'in_progress' | 'synced' | 'error';
  @timestamp('created_at') createdAt!: number;
  @timestamp('updated_at') updatedAt!: number;
}

export class SyncLog extends Model {
  static table = 'sync_log';

  @text('operation') operation!: 'create' | 'update' | 'delete';
  @text('entity_type') entityType!: string;
  @text('entity_id') entityId!: string;
  @field('local_version') localVersion!: number;
  @field('remote_version') remoteVersion?: number;
  @field('data') data!: string; // JSON
  @field('status') status!: 'pending' | 'synced' | 'conflict';
  @field('conflict_data') conflictData?: string; // JSON
  @timestamp('created_at') createdAt!: number;
  @timestamp('synced_at') syncedAt?: number;
}
```

### Database Initialization

```typescript
// db/index.ts
import { Database } from '@nozbe/watermelondb';
import SQLiteAdapter from '@nozbe/watermelondb/adapters/sqlite';
import { mySchema } from './schema';
import { User, Post, Comment, Like, SyncLog } from './models';

const adapter = new SQLiteAdapter({
  schema: mySchema,
  dbName: 'viralvine.db',
  jsi: true,
  onSetUpError: (error) => console.error('Database setup error:', error),
});

export const database = new Database({
  adapter,
  modelClasses: [User, Post, Comment, Like, SyncLog],
});

export { User, Post, Comment, Like, SyncLog };
```

---

## Part 2: Sync Engine Implementation

### Core Sync Service

```typescript
// services/syncEngine.ts
import { database } from '@/db';
import { SyncLog, Post, Comment, Like } from '@/db/models';
import { Q } from '@nozbe/watermelondb';

interface SyncConflict {
  local: any;
  remote: any;
  resolved: any;
}

export class SyncEngine {
  private isEnabled: boolean = true;
  private isSyncing: boolean = false;
  private lastSyncTimestamp: number = 0;

  async initialize() {
    // Load last sync timestamp from storage
    const lastSync = await AsyncStorage.getItem('last_sync_timestamp');
    if (lastSync) {
      this.lastSyncTimestamp = parseInt(lastSync);
    }
  }

  async startSync() {
    if (this.isSyncing) {
      console.log('Sync already in progress');
      return;
    }

    this.isSyncing = true;
    console.log('Starting sync...');

    try {
      // 1. Push local changes first
      await this.pushLocalChanges();

      // 2. Pull remote changes
      await this.pullRemoteChanges();

      // 3. Resolve conflicts
      await this.resolveConflicts();

      // 4. Mark sync complete
      this.lastSyncTimestamp = Date.now();
      await AsyncStorage.setItem('last_sync_timestamp', this.lastSyncTimestamp.toString());

      console.log('Sync completed successfully');
    } catch (error) {
      console.error('Sync failed:', error);
      throw error;
    } finally {
      this.isSyncing = false;
    }
  }

  async pushLocalChanges() {
    console.log('Pushing local changes...');

    // Get pending sync logs
    const pendingLogs = await database.get<SyncLog>('sync_log')
      .query(Q.where('status', Q.eq('pending')))
      .fetch();

    for (const log of pendingLogs) {
      try {
        await log.update((syncLog) => {
          syncLog.status = 'in_progress';
        });

        const data = JSON.parse(log.data);

        // Send to backend
        const response = await this.sendChangeToBackend({
          operation: log.operation,
          entityType: log.entityType,
          entityId: log.entityId,
          data,
          localVersion: log.localVersion,
        });

        // Verify push succeeded
        if (response.success) {
          await log.update((syncLog) => {
            syncLog.status = 'synced';
            syncLog.remoteVersion = response.remoteVersion;
            syncLog.syncedAt = Date.now();
          });
        } else if (response.conflict) {
          // Handle conflict
          await log.update((syncLog) => {
            syncLog.status = 'conflict';
            syncLog.conflictData = JSON.stringify(response.remoteData);
          });
        } else {
          throw new Error('Failed to push change');
        }
      } catch (error) {
        console.error(`Failed to push change for ${log.entityId}:`, error);
        // Leave as pending for retry
      }
    }
  }

  async pullRemoteChanges() {
    console.log('Pulling remote changes...');

    try {
      const response = await fetch(
        `${process.env.EXPO_PUBLIC_API_URL}/sync/changes?since=${this.lastSyncTimestamp}`,
        {
          headers: {
            Authorization: `Bearer ${await getToken()}`,
          },
        }
      );

      const { changes } = await response.json();

      for (const change of changes) {
        await this.applyRemoteChange(change);
      }
    } catch (error) {
      console.error('Failed to pull remote changes:', error);
      throw error;
    }
  }

  private async applyRemoteChange(change: any) {
    const { operation, entityType, entityId, data, remoteVersion } = change;

    try {
      switch (operation) {
        case 'create':
        case 'update':
          await this.upsertEntity(entityType, {
            ...data,
            id: entityId,
          }, remoteVersion);
          break;

        case 'delete':
          await this.deleteEntity(entityType, entityId);
          break;
      }
    } catch (error) {
      console.error(`Failed to apply ${operation} for ${entityType}:`, error);
    }
  }

  private async upsertEntity(entityType: string, data: any, remoteVersion: number) {
    const table = database.get(entityType);
    const existing = await table.find(data.id).catch(() => null);

    if (existing) {
      // Update
      await existing.update((entity) => {
        Object.assign(entity, data);
      });
    } else {
      // Create
      await database.write(async () => {
        await table.create((entity) => {
          Object.assign(entity, data);
        });
      });
    }
  }

  private async deleteEntity(entityType: string, entityId: string) {
    const table = database.get(entityType);
    const entity = await table.find(entityId).catch(() => null);

    if (entity) {
      await entity.destroyPermanently();
    }
  }

  async resolveConflicts() {
    console.log('Resolving conflicts...');

    const conflictLogs = await database.get<SyncLog>('sync_log')
      .query(Q.where('status', Q.eq('conflict')))
      .fetch();

    for (const log of conflictLogs) {
      try {
        const resolution = await this.resolveConflict(
          JSON.parse(log.data),
          JSON.parse(log.conflictData || '{}')
        );

        // Use resolved version
        await log.update((syncLog) => {
          syncLog.data = JSON.stringify(resolution);
          syncLog.status = 'pending'; // Re-push with resolved data
        });

        // Re-apply locally
        await this.upsertEntity(log.entityType, {
          ...resolution,
          id: log.entityId,
        }, log.remoteVersion || 0);
      } catch (error) {
        console.error(`Failed to resolve conflict for ${log.entityId}:`, error);
      }
    }
  }

  private async resolveConflict(local: any, remote: any): Promise<any> {
    // Last-write-wins strategy (simple)
    // In production, implement field-level merging or CRDT logic
    return local.updatedAt > remote.updatedAt ? local : remote;

    // Alternative: Field-level merge
    // return {
    //   ...remote,
    //   ...local,
    //   updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    // };
  }

  private async sendChangeToBackend(change: any) {
    const response = await fetch(
      `${process.env.EXPO_PUBLIC_API_URL}/sync/push`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await getToken()}`,
        },
        body: JSON.stringify(change),
      }
    );

    return response.json();
  }
}
```

---

## Part 3: Offline State Management

### Online/Offline Detection

```typescript
// hooks/useNetworkStatus.ts
import { useEffect, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';

export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(true);
  const [isConnecting, setIsConnecting] = useState(false);

  useEffect(() => {
    // Subscribe to network state updates
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      setIsConnecting(state.isInternetReachable === null);

      console.log('Network status:', {
        isConnected: state.isConnected,
        isReachable: state.isInternetReachable,
        type: state.type,
      });

      if (online && !isConnecting) {
        // Trigger sync when back online
        triggerSync();
      }
    });

    // Check initial state
    NetInfo.fetch().then((state) => {
      setIsOnline(state.isConnected ?? false);
    });

    return unsubscribe;
  }, []);

  return { isOnline, isConnecting };
}

async function triggerSync() {
  try {
    const syncEngine = new SyncEngine();
    await syncEngine.startSync();
  } catch (error) {
    console.error('Auto-sync failed:', error);
  }
}
```

### Optimistic Updates

```typescript
// hooks/useOptimisticUpdate.ts
import { database } from '@/db';
import { SyncLog } from '@/db/models';

export function useOptimisticUpdate() {
  async function createPost(postData: any) {
    // 1. Create post locally with pending status
    const newPost = await database.write(async () => {
      return await database.get('posts').create((post) => {
        Object.assign(post, {
          ...postData,
          syncStatus: 'pending',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      });
    });

    // 2. Log the change for sync
    await database.write(async () => {
      await database.get('sync_log').create((log) => {
        log.operation = 'create';
        log.entityType = 'posts';
        log.entityId = newPost.id;
        log.localVersion = 1;
        log.data = JSON.stringify(postData);
        log.status = 'pending';
        log.createdAt = Date.now();
      });
    });

    // 3. Push to server asynchronously
    pushToServer('posts', newPost.id, 'create', postData).then(
      async (result) => {
        await newPost.updateSyncStatus('synced');
      }
    ).catch(async (error) => {
      console.error('Failed to sync post:', error);
      await newPost.updateSyncStatus('error');
    });

    return newPost;
  }

  async function likePost(postId: string) {
    // 1. Update like count optimistically
    const post = await database.get('posts').find(postId);
    const wasLiked = post.isLikedByMe;

    const originalCount = post.likeCount;
    const originalLiked = post.isLikedByMe;

    // Update optimistically
    await post.update((p) => {
      p.isLikedByMe = !wasLiked;
      p.likeCount = wasLiked ? originalCount - 1 : originalCount + 1;
      p.syncStatus = 'pending';
    });

    // 2. Try to sync
    try {
      await fetch(`${process.env.EXPO_PUBLIC_API_URL}/posts/${postId}/like`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await getToken()}`,
        },
      });

      // Mark synced
      await post.updateSyncStatus('synced');
    } catch (error) {
      // Revert on error
      await post.update((p) => {
        p.isLikedByMe = originalLiked;
        p.likeCount = originalCount;
        p.syncStatus = 'error';
      });

      throw error;
    }
  }

  return {
    createPost,
    likePost,
  };
}
```

---

## Part 4: Offline UI Indicators

### Network Status UI

```typescript
// components/NetworkStatus.tsx
import React from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export function NetworkStatus() {
  const { isOnline, isConnecting } = useNetworkStatus();
  const [slideAnim] = React.useState(new Animated.Value(-100));

  const status = isConnecting ? 'Connecting...' : isOnline ? 'Online' : 'Offline';
  const color = isConnecting ? '#FFA500' : isOnline ? '#4CAF50' : '#F44336';

  React.useEffect(() => {
    if (!isOnline) {
      Animated.slideInUp(slideAnim).start();
    } else {
      Animated.slideOutUp(slideAnim).start();
    }
  }, [isOnline, slideAnim]);

  if (isOnline && !isConnecting) return null; // Hide when online

  return (
    <Animated.View
      style={[
        styles.container,
        { transform: [{ translateY: slideAnim }] },
        { backgroundColor: color },
      ]}
    >
      <Text style={styles.text}>{status}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  text: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
});
```

### Sync Status Badges

```typescript
// components/SyncStatusBadge.tsx
import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';

interface SyncStatusBadgeProps {
  status: 'pending' | 'in_progress' | 'synced' | 'error';
}

export function SyncStatusBadge({ status }: SyncStatusBadgeProps) {
  const colors = {
    pending: '#FFA500',
    in_progress: '#2196F3',
    synced: '#4CAF50',
    error: '#F44336',
  };

  const icons = {
    pending: '⏳',
    in_progress: '🔄',
    synced: '✓',
    error: '✕',
  };

  return (
    <View style={[styles.container, { backgroundColor: colors[status] }]}>
      {status === 'in_progress' ? (
        <ActivityIndicator size="small" color="#fff" />
      ) : (
        <Text style={styles.icon}>{icons[status]}</Text>
      )}
      <Text style={styles.label}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    gap: 4,
  },
  icon: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  label: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
  },
});
```

---

## Part 5: Data Consistency & Versioning

### Version Tracking

```typescript
// services/versionControl.ts
export interface VersionedEntity {
  id: string;
  data: any;
  localVersion: number;
  remoteVersion: number;
  lastModifiedBy: string; // User ID
  lastModifiedAt: number;
}

export class VersionControl {
  // Implements Last-Write-Wins (LWW) strategy
  static resolveConflict(
    local: VersionedEntity,
    remote: VersionedEntity
  ): {
    preferred: 'local' | 'remote';
    merged: VersionedEntity;
  } {
    // Simple LWW: newer timestamp wins
    if (local.lastModifiedAt > remote.lastModifiedAt) {
      return {
        preferred: 'local',
        merged: local,
      };
    }

    if (remote.lastModifiedAt > local.lastModifiedAt) {
      return {
        preferred: 'remote',
        merged: remote,
      };
    }

    // Timestamps equal: use user ID as tiebreaker (deterministic)
    const preferred = local.lastModifiedBy > remote.lastModifiedBy ? 'local' : 'remote';
    return {
      preferred,
      merged: preferred === 'local' ? local : remote,
    };
  }

  // Field-level merging (more sophisticated)
  static mergeFields(local: any, remote: any, schema: string[]): any {
    const merged = {};

    for (const field of schema) {
      const localValue = local[field];
      const remoteValue = remote[field];

      if (localValue?.lastModified > remoteValue?.lastModified) {
        merged[field] = localValue;
      } else {
        merged[field] = remoteValue;
      }
    }

    return merged;
  }
}
```

---

## Part 6: Testing Offline Scenarios

### Network Simulation Hook

```typescript
// hooks/useNetworkSimulation.ts
import { useEffect } from 'react';
import NetInfo from '@react-native-community/netinfo';

export function useNetworkSimulation() {
  async function simulateOffline(duration: number = 5000) {
    console.log('Simulating offline for', duration, 'ms');
    // In testing: trigger error scenarios, verify queuing
  }

  async function simulateSlow3G(duration: number = 10000) {
    console.log('Simulating slow 3G for', duration, 'ms');
  }

  async function simulateHighLatency() {
    // Add custom latency to all requests
  }

  return {
    simulateOffline,
    simulateSlow3G,
    simulateHighLatency,
  };
}
```

### Offline Flow Testing

```typescript
// __tests__/offlineFlow.test.ts
describe('Offline-First Flow', () => {
  it('should queue operations when offline', async () => {
    // Simulate offline
    NetInfo.fetch = jest.fn().mockResolvedValue({
      isConnected: false,
      isReachable: false,
    });

    // Create post
    const post = await createPost({ title: 'Test' });
    expect(post.syncStatus).toBe('pending');

    // Verify in sync log
    const logs = await database.get('sync_log').query().fetch();
    expect(logs.length).toBeGreaterThan(0);
  });

  it('should sync when back online', async () => {
    // Start offline
    NetInfo.fetch = jest.fn().mockResolvedValue({
      isConnected: false,
    });

    const post = await createPost({ title: 'Test' });
    expect(post.syncStatus).toBe('pending');

    // Come back online
    NetInfo.fetch = jest.fn().mockResolvedValue({
      isConnected: true,
    });

    // Trigger sync
    await triggerSync();

    // Verify synced
    const updated = await database.get('posts').find(post.id);
    expect(updated.syncStatus).toBe('synced');
  });

  it('should resolve conflicts correctly', async () => {
    const local = { title: 'Local Title', updatedAt: Date.now() };
    const remote = { title: 'Remote Title', updatedAt: Date.now() - 1000 };

    const resolved = await resolveConflict(local, remote);
    expect(resolved.title).toBe('Local Title');
  });
});
```

---

Related: [NATIVE_iOS_FEATURES.md](NATIVE_iOS_FEATURES.md), [NATIVE_ANDROID_FEATURES.md](NATIVE_ANDROID_FEATURES.md), [NOTIFICATIONS_SYSTEM.md](NOTIFICATIONS_SYSTEM.md)
