# Mobile SDK Setup (React Native & Expo)

## Overview

Complete mobile development setup for iOS and Android using React Native with Expo, integrated with ViralVine's GraphQL API.

---

## Part 1: Project Setup

### Create Expo Project

```bash
# Initialize new Expo project
npx create-expo-app ViralVineApp
cd ViralVineApp

# Install Apollo Client and dependencies
npm install @apollo/client graphql graphql-ws
npm install @react-native-async-storage/async-storage
npm install react-native-gesture-handler react-native-reanimated
npm install expo-font expo-splash-screen
npm install @react-navigation/native @react-navigation/bottom-tabs
npm install lottie-react-native
```

### App Directory Structure

```
ViralVineApp/
├── app/
│   ├── _layout.tsx          # Root layout
│   ├── (auth)/
│   │   ├── login.tsx
│   │   └── register.tsx
│   └── (app)/
│       ├── index.tsx        # Home feed
│       ├── campaigns.tsx    # Campaigns tab
│       ├── profile.tsx      # Profile tab
│       └── [postId].tsx     # Post detail
├── api/
│   ├── apollo-client.ts     # Apollo setup
│   └── config.ts
├── components/
│   ├── PostCard.tsx
│   ├── UserAvatar.tsx
│   └── LoadingSpinner.tsx
├── hooks/
│   ├── useUser.ts
│   └── usePost.ts
├── generated/               # Generated types (from codegen)
│   ├── graphql.ts
│   └── hooks.ts
└── app.json
```

---

## Part 2: Apollo Client for React Native

### Mobile-Specific Configuration

```typescript
// api/apollo-client.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApolloClient, InMemoryCache, HttpLink, split, from } from '@apollo/client';
import { onError } from 'apollo-link-error';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { createClient } from 'graphql-ws';
import { getMainDefinition } from '@apollo/client/utilities';

// Device info for API
import { Platform } from 'react-native';
import * as Application from 'expo-application';

const API_URL = 'https://api.viralvine.io/graphql';
const WS_URL = 'wss://api.viralvine.io/graphql';

// Error handling (mobile-specific)
const errorLink = onError(({ graphQLErrors, networkError, operation, forward }) => {
  if (graphQLErrors) {
    graphQLErrors.forEach(({ message, extensions }) => {
      console.log(`[GraphQL error]: ${message}`);

      // Clear auth on 401
      if (extensions?.code === 'UNAUTHENTICATED') {
        AsyncStorage.removeItem('authToken');
        // Navigation handled by auth context
      }

      // Log for analytics
      console.error({
        error: message,
        operation: operation.operationName,
        extensions,
      });
    });
  }

  if (networkError) {
    console.error(`[Network error]: ${networkError}`);
    
    // Handle offline
    if (!('statusCode' in networkError)) {
      console.log('Device is offline');
    }
  }
});

// HTTP link with headers
const httpLink = new HttpLink({
  uri: API_URL,
  credentials: 'include',
  fetchOptions: {
    timeout: 30000, // 30s timeout for mobile networks
  },
  headers: {
    'User-Agent': `ViralVine-Mobile/${Application.nativeApplicationVersion} (${Platform.OS})`,
  },
  fetch: async (uri, options) => {
    // Add auth token to every request
    const token = await AsyncStorage.getItem('authToken');
    if (token) {
      options.headers.Authorization = `Bearer ${token}`;
    }

    return fetch(uri, options);
  },
});

// WebSocket link for subscriptions
const wsLink = new GraphQLWsLink(
  createClient({
    url: WS_URL,
    connectionParams: async () => {
      const token = await AsyncStorage.getItem('authToken');
      return token ? { token } : {};
    },
    retryAttempts: 5,
    shouldRetry: () => true,
    keepalive: 30_000,
    on: {
      connected: () => console.log('WebSocket connected'),
      error: (err) => console.error('WebSocket error:', err),
      closed: () => console.log('WebSocket closed'),
    },
  })
);

// Split logic for subscriptions
const link = split(
  ({ query }) => {
    const definition = getMainDefinition(query);
    return (
      definition.kind === 'OperationDefinition' &&
      definition.operation === 'subscription'
    );
  },
  wsLink,
  from([errorLink, httpLink])
);

// Cache with type policies
const cache = new InMemoryCache({
  typePolicies: {
    Query: {
      fields: {
        // Infinite scroll for posts
        posts: {
          keyArgs: false,
          merge(existing = {}, incoming) {
            return {
              ...incoming,
              edges: [...(existing.edges || []), ...incoming.edges],
            };
          },
        },
      },
    },
    User: {
      keyFields: ['id'],
      fields: {
        isFollowing: {
          read(value) {
            return value ?? false;
          },
        },
      },
    },
  },
});

// Create Apollo Client
export const apolloClient = new ApolloClient({
  link,
  cache,
  defaultOptions: {
    watchQuery: {
      fetchPolicy: 'cache-and-network',
      errorPolicy: 'continue',
    },
    query: {
      fetchPolicy: 'cache-first',
      errorPolicy: 'all',
    },
  },
});
```

---

## Part 3: Auth Context & Token Management

### Auth Provider

```typescript
// context/AuthContext.tsx
import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apolloClient } from '@/api/apollo-client';

interface AuthContextType {
  isSignedIn: boolean;
  isLoading: boolean;
  user: { id: string; username: string } | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<{ id: string; username: string } | null>(null);

  // Check if user is already logged in
  useEffect(() => {
    const bootstrapAsync = async () => {
      try {
        const token = await AsyncStorage.getItem('authToken');
        const userData = await AsyncStorage.getItem('user');

        if (token && userData) {
          setIsSignedIn(true);
          setUser(JSON.parse(userData));
        }
      } catch (e) {
        console.error('Failed to restore token:', e);
      } finally {
        setIsLoading(false);
      }
    };

    bootstrapAsync();
  }, []);

  const signIn = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const response = await fetch('https://api.viralvine.io/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Login failed');
      }

      await AsyncStorage.setItem('authToken', data.token);
      await AsyncStorage.setItem('user', JSON.stringify(data.user));

      setIsSignedIn(true);
      setUser(data.user);

      // Clear Apollo cache on new login
      apolloClient.cache.reset();
    } finally {
      setIsLoading(false);
    }
  };

  const signUp = async (email: string, username: string, password: string) => {
    setIsLoading(true);
    try {
      const response = await fetch('https://api.viralvine.io/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, username, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Signup failed');
      }

      await AsyncStorage.setItem('authToken', data.token);
      await AsyncStorage.setItem('user', JSON.stringify(data.user));

      setIsSignedIn(true);
      setUser(data.user);
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    setIsLoading(true);
    try {
      await AsyncStorage.removeItem('authToken');
      await AsyncStorage.removeItem('user');
      setIsSignedIn(false);
      setUser(null);
      apolloClient.cache.reset();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider value={{ isSignedIn, isLoading, user, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
```

---

## Part 4: React Native Hooks

### Post Feed Hooks

```typescript
// hooks/usePost.ts
import { useQuery, useMutation, useSubscription } from '@apollo/client';
import { 
  GetPostDocument, 
  CreatePostDocument,
  LikePostDocument,
  OnPostEngagedDocument 
} from '@/generated';

export const usePost = (postId: string) => {
  const { data, loading, error, refetch } = useQuery(GetPostDocument, {
    variables: { id: postId },
    skip: !postId,
    pollInterval: 30000, // Refresh every 30s
  });

  return {
    post: data?.post,
    loading,
    error,
    refetch,
  };
};

export const useFeedPosts = (first: number = 20) => {
  const { data, loading, error, fetchMore } = useQuery(GetPostsDocument, {
    variables: { first },
  });

  const loadMore = () => {
    const endCursor = data?.posts.pageInfo.endCursor;
    if (endCursor) {
      fetchMore({
        variables: { after: endCursor },
      });
    }
  };

  return {
    posts: data?.posts.edges.map(e => e.node) ?? [],
    hasMore: data?.posts.pageInfo.hasNextPage ?? false,
    loadMore,
    loading,
    error,
  };
};

export const useCreatePost = () => {
  const [mutate, { loading, error }] = useMutation(CreatePostDocument);

  const createPost = async (input: any) => {
    try {
      const result = await mutate({ variables: { input } });
      return {
        success: !!result.data,
        post: result.data?.createPost.post,
      };
    } catch (err) {
      return { success: false, error: err };
    }
  };

  return { createPost, loading, error };
};

export const useLikePost = () => {
  const [mutate, { loading }] = useMutation(LikePostDocument);

  const like = async (postId: string) => {
    try {
      await mutate({ variables: { postId } });
      return { success: true };
    } catch (err) {
      return { success: false, error: err };
    }
  };

  return { like, loading };
};

// Real-time engagement updates
export const usePostEngagement = (postId: string) => {
  const { data, loading } = useSubscription(OnPostEngagedDocument, {
    variables: { postId },
    skip: !postId,
  });

  return {
    engagement: data?.postEngaged,
    loading,
  };
};
```

---

## Part 5: Mobile Components

### Feed Screen

```typescript
// app/(app)/index.tsx
import React, { useCallback, useState } from 'react';
import { View, FlatList, StyleSheet, RefreshControl, Text } from 'react-native';
import { useFeedPosts } from '@/hooks/usePost';
import { PostCard } from '@/components/PostCard';
import { LoadingSpinner } from '@/components/LoadingSpinner';

export default function HomeScreen() {
  const { posts, loading, error, loadMore, hasMore } = useFeedPosts();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    // Refetch posts
    setRefreshing(false);
  }, []);

  const handleEndReached = useCallback(() => {
    if (hasMore && !loading) {
      loadMore();
    }
  }, [hasMore, loading, loadMore]);

  if (error) {
    return (
      <View style={styles.container}>
        <Text style={styles.error}>Failed to load posts</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={posts}
        renderItem={({ item }) => <PostCard post={item} />}
        keyExtractor={(item) => item.id}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#0066cc"
          />
        }
        ListFooterComponent={
          loading && posts.length > 0 ? <LoadingSpinner /> : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  error: {
    color: 'red',
    fontSize: 16,
    textAlign: 'center',
  },
});
```

### Post Card Component

```typescript
// components/PostCard.tsx
import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useLikePost, usePostEngagement } from '@/hooks/usePost';
import { Ionicons } from '@expo/vector-icons';

export function PostCard({ post, onPress }: any) {
  const [isLiked, setIsLiked] = useState(false);
  const { like, loading: liking } = useLikePost();
  const { engagement } = usePostEngagement(post.id);

  const handleLike = async () => {
    const result = await like(post.id);
    if (result.success) {
      setIsLiked(!isLiked);
    }
  };

  const displayLikeCount = engagement?.count ?? post.likeCount;

  return (
    <TouchableOpacity style={styles.container} onPress={onPress}>
      {/* Author */}
      <View style={styles.header}>
        <Image
          source={{ uri: post.author.avatar }}
          style={styles.avatar}
        />
        <View>
          <Text style={styles.username}>{post.author.username}</Text>
          <Text style={styles.timestamp}>
            {new Date(post.createdAt).toLocaleDateString()}
          </Text>
        </View>
      </View>

      {/* Content */}
      <Text style={styles.title}>{post.title}</Text>
      <Text style={styles.content}>{post.content}</Text>

      {/* Engagement */}
      <View style={styles.engagement}>
        <TouchableOpacity
          style={styles.button}
          onPress={handleLike}
          disabled={liking}
        >
          <Ionicons
            name={isLiked ? 'heart' : 'heart-outline'}
            size={20}
            color={isLiked ? '#ff0000' : '#333'}
          />
          <Text style={styles.count}>{displayLikeCount}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.button}>
          <Ionicons name="chatbubble-outline" size={20} color="#333" />
          <Text style={styles.count}>{post.commentCount}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.button}>
          <Ionicons name="share-social-outline" size={20} color="#333" />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  header: {
    flexDirection: 'row',
    marginBottom: 12,
    alignItems: 'center',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 10,
  },
  username: {
    fontSize: 14,
    fontWeight: '600',
  },
  timestamp: {
    fontSize: 12,
    color: '#999',
  },
  title: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  content: {
    fontSize: 14,
    color: '#333',
    marginBottom: 12,
    lineHeight: 20,
  },
  engagement: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
  },
  count: {
    fontSize: 12,
    color: '#666',
  },
});
```

### Profile Screen

```typescript
// app/(app)/profile.tsx
import React from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { useUser } from '@/hooks/useUser';

export default function ProfileScreen() {
  const { user: authUser, signOut } = useAuth();
  const { user, loading } = useUser(authUser?.id!);

  if (loading) {
    return <Text>Loading...</Text>;
  }

  return (
    <ScrollView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Image
          source={{ uri: user?.avatar }}
          style={styles.headerImage}
        />
      </View>

      {/* Info */}
      <View style={styles.infoContainer}>
        <Text style={styles.username}>{user?.username}</Text>
        <Text style={styles.bio}>{user?.bio}</Text>

        {/* Stats */}
        <View style={styles.statsContainer}>
          <View style={styles.stat}>
            <Text style={styles.statNumber}>{user?.followerCount}</Text>
            <Text style={styles.statLabel}>Followers</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statNumber}>{user?.followingCount}</Text>
            <Text style={styles.statLabel}>Following</Text>
          </View>
        </View>

        {/* Logout */}
        <TouchableOpacity style={styles.logoutButton} onPress={signOut}>
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    height: 200,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerImage: {
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 3,
    borderColor: '#fff',
  },
  infoContainer: {
    padding: 20,
    alignItems: 'center',
  },
  username: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  bio: {
    fontSize: 14,
    color: '#666',
    marginBottom: 20,
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 30,
    width: '100%',
  },
  stat: {
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  statLabel: {
    fontSize: 12,
    color: '#999',
  },
  logoutButton: {
    backgroundColor: '#ff3b30',
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 8,
  },
  logoutText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
});
```

---

## Part 6: Root Navigation

### Navigation Setup

```typescript
// app/_layout.tsx
import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { ApolloProvider } from '@apollo/client';
import { apolloClient } from '@/api/apollo-client';
import { AuthProvider, useAuth } from '@/context/AuthContext';

// Screens
import LoginScreen from './auth/login';
import RegisterScreen from './auth/register';
import HomeScreen from './app/index';
import CampaignsScreen from './app/campaigns';
import ProfileScreen from './app/profile';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function AuthStack() {
  return (
    <Stack.Navigator
      screenOptions={{ headerShown: false }}
    >
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
    </Stack.Navigator>
  );
}

function AppTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let iconName;
          if (route.name === 'Home') iconName = focused ? 'home' : 'home-outline';
          else if (route.name === 'Campaigns') iconName = focused ? 'list' : 'list-outline';
          else if (route.name === 'Profile') iconName = focused ? 'person' : 'person-outline';

          return <Ionicons name={iconName} size={size} color={color} />;
        },
        tabBarActiveTintColor: '#0066cc',
        tabBarInactiveTintColor: 'gray',
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Campaigns" component={CampaignsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { isSignedIn, isLoading } = useAuth();

  if (isLoading) {
    return <Text>Loading...</Text>; // Splash screen
  }

  return (
    <NavigationContainer>
      {isSignedIn ? <AppTabs /> : <AuthStack />}
    </NavigationContainer>
  );
}

export default function RootLayout() {
  return (
    <ApolloProvider client={apolloClient}>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </ApolloProvider>
  );
}
```

---

## Part 7: App Configuration

### app.json

```json
{
  "expo": {
    "name": "ViralVine",
    "slug": "viralvine",
    "version": "1.0.0",
    "orientation": "portrait",
    "icon": "./assets/icon.png",
    "userInterfaceStyle": "light",
    "splash": {
      "image": "./assets/splash.png",
      "resizeMode": "contain",
      "backgroundColor": "#ffffff"
    },
    "ios": {
      "supportsTabletMode": true,
      "bundleIdentifier": "com.viralvine.app"
    },
    "android": {
      "adaptiveIcon": {
        "foregroundImage": "./assets/adaptive-icon.png",
        "backgroundColor": "#ffffff"
      },
      "package": "com.viralvine"
    },
    "web": {
      "bundler": "metro",
      "output": "static",
      "favicon": "./assets/favicon.png"
    },
    "plugins": [
      [
        "expo-build-properties",
        {
          "ios": {
            "deploymentTarget": "13.0"
          },
          "android": {
            "compileSdkVersion": 33,
            "targetSdkVersion": 34,
            "minSdkVersion": 21
          }
        }
      ]
    ],
    "extra": {
      "eas": {
        "projectId": "your-project-id"
      }
    }
  }
}
```

### Environment Setup

```bash
# .env
EXPO_PUBLIC_GRAPHQL_URL=https://api.viralvine.io/graphql
EXPO_PUBLIC_GRAPHQL_WS_URL=wss://api.viralvine.io/graphql
EXPO_PUBLIC_API_URL=https://api.viralvine.io
```

---

## Part 8: Building & Publishing

### Development

```bash
# Run locally
npx expo start

# Open in iOS Simulator
i

# Open in Android Emulator
a

# Open in Expo Go app
w
```

### Build for Store

```bash
# Install EAS CLI
npm install -g eas-cli

# Configure for iOS/Android
eas build --platform ios --auto-submit
eas build --platform android

# Submit to App Store / Google Play
eas submit --platform ios
eas submit --platform android
```

---

Related: [CLIENT_SDK_GENERATION.md](CLIENT_SDK_GENERATION.md), [APOLLO_CLIENT_SDK.md](APOLLO_CLIENT_SDK.md)
