# Apollo Client SDK & React Hooks Library

## Overview

Production-ready Apollo Client configuration with custom hooks, utilities, and patterns for ViralVine's React/Next.js applications.

---

## Part 1: Apollo Client Setup

### Installation

```bash
npm install @apollo/client graphql @apollo/experimental-nextjs-app-router
npm install apollo-link-error apollo-link-retry
npm install @apollo/client/link/persisted-queries
```

### Client Configuration

```typescript
// src/api/apollo-client.ts
import { ApolloClient, InMemoryCache, HttpLink, split, from } from '@apollo/client';
import { onError } from 'apollo-link-error';
import { RetryLink } from 'apollo-link-retry';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { getMainDefinition } from '@apollo/client/utilities';
import { createClient } from 'graphql-ws';

// Error handling
const errorLink = onError(({ graphQLErrors, networkError, operation, forward }) => {
  if (graphQLErrors) {
    graphQLErrors.forEach(({ message, extensions }) => {
      console.error(`[GraphQL error]: ${message}`);
      
      // Handle specific error types
      if (extensions?.code === 'UNAUTHENTICATED') {
        // Clear auth and redirect to login
        localStorage.removeItem('token');
        window.location.href = '/login';
      }
      
      if (extensions?.code === 'FORBIDDEN') {
        // User lacks permission
        console.error('Access denied');
      }
      
      if (extensions?.code === 'RATE_LIMITED') {
        // Rate limit exceeded
        console.warn(`Rate limited. Retry after ${extensions.retryAfter}s`);
      }
    });
  }

  if (networkError) {
    console.error(`[Network error]: ${networkError}`);
    
    if (networkError.statusCode === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
  }
});

// Retry logic
const retryLink = new RetryLink({
  delay: {
    initial: 300,
    max: 30000,
    jitter: true,
  },
  attempts: {
    max: 5,
    retryIf: (error) => {
      // Retry on network errors or specific GraphQL errors
      if (error.networkError) return true;
      return error.graphQLErrors?.some(e => 
        ['RATE_LIMITED', 'INTERNAL_ERROR'].includes(e.extensions?.code)
      );
    },
  },
});

// HTTP link
const httpLink = new HttpLink({
  uri: process.env.NEXT_PUBLIC_GRAPHQL_URL || 'https://api.viralvine.io/graphql',
  credentials: 'include',
  headers: {
    'Apollo-Require-Preflight': 'true',
  },
});

// WebSocket link for subscriptions
const wsLink = new GraphQLWsLink(
  createClient({
    url: process.env.NEXT_PUBLIC_GRAPHQL_WS_URL?.replace('https', 'wss') || 'wss://api.viralvine.io/graphql',
    connectionParams: async () => {
      const token = localStorage.getItem('token');
      return token ? { token } : {};
    },
    retryAttempts: 5,
    shouldRetry: () => true,
    keepalive: 30_000,
  })
);

// Combine links
const link = split(
  ({ query }) => {
    const definition = getMainDefinition(query);
    return (
      definition.kind === 'OperationDefinition' &&
      definition.operation === 'subscription'
    );
  },
  wsLink,
  from([errorLink, retryLink, httpLink])
);

// Cache with custom type policies
const cache = new InMemoryCache({
  typePolicies: {
    Query: {
      fields: {
        // Custom pagination handling
        users: {
          keyArgs: false,
          merge(existing = {}, incoming) {
            return {
              ...incoming,
              edges: [...(existing.edges || []), ...incoming.edges],
            };
          },
        },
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
        // Local-only fields
        isFollowed: {
          read(value, { readField }) {
            return value ?? localStorage.getItem(`following:${readField('id')}`) === 'true';
          },
        },
      },
    },
  },
});

// Create client
export const apolloClient = new ApolloClient({
  link,
  cache,
  connectToDevTools: process.env.NODE_ENV === 'development',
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

## Part 2: Custom Hooks Library

### User Hooks

```typescript
// src/hooks/useUser.ts
import { useQuery, useMutation } from '@apollo/client';
import { GetUserDocument, UpdateUserDocument } from '@/generated';
import type { GetUserQuery, UpdateUserMutation } from '@/generated';

export const useUser = (userId: string) => {
  const { data, loading, error, refetch } = useQuery(GetUserDocument, {
    variables: { id: userId },
    skip: !userId,
  });

  return {
    user: data?.user,
    loading,
    error,
    refetch,
  };
};

export const useCurrentUser = () => {
  const token = localStorage.getItem('token');
  return useUser(token ? 'me' : '');
};

export const useUpdateUser = () => {
  const [mutate, { loading, error }] = useMutation(UpdateUserDocument);

  const updateUser = async (input: UpdateUserInput) => {
    try {
      const result = await mutate({ variables: { input } });
      return {
        success: true,
        user: result.data?.updateUser.user,
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Unknown error',
      };
    }
  };

  return { updateUser, loading, error };
};

export const useUsers = (first: number = 20) => {
  const { data, loading, error, fetchMore } = useQuery(GetUsersDocument, {
    variables: { first },
  });

  const loadMore = () => {
    const endCursor = data?.users.pageInfo.endCursor;
    if (endCursor) {
      fetchMore({
        variables: { after: endCursor },
        updateQuery: (prev, { fetchMoreResult }) => {
          return {
            users: {
              ...fetchMoreResult.users,
              edges: [
                ...prev.users.edges,
                ...fetchMoreResult.users.edges,
              ],
            },
          };
        },
      });
    }
  };

  return {
    users: data?.users.edges.map(e => e.node) ?? [],
    hasMore: data?.users.pageInfo.hasNextPage ?? false,
    loadMore,
    loading,
    error,
  };
};
```

### Post Hooks

```typescript
// src/hooks/usePost.ts
import { useQuery, useMutation } from '@apollo/client';
import { 
  GetPostDocument, 
  CreatePostDocument, 
  LikePostDocument,
  CommentOnPostDocument 
} from '@/generated';

export const usePost = (postId: string) => {
  const { data, loading, error, refetch } = useQuery(GetPostDocument, {
    variables: { id: postId },
    skip: !postId,
  });

  return {
    post: data?.post,
    loading,
    error,
    refetch,
  };
};

export const useCreatePost = () => {
  const [mutate, { loading, error }] = useMutation(CreatePostDocument, {
    update(cache, { data }) {
      // Add new post to cache
      const newPost = data?.createPost.post;
      if (newPost) {
        cache.modify({
          fields: {
            posts(existing = []) {
              return [newPost, ...existing];
            },
          },
        });
      }
    },
  });

  const createPost = async (input: CreatePostInput) => {
    try {
      const result = await mutate({ variables: { input } });
      return {
        success: true,
        post: result.data?.createPost.post,
        errors: result.data?.createPost.errors,
      };
    } catch (err) {
      return {
        success: false,
        error: err,
      };
    }
  };

  return { createPost, loading, error };
};

export const useLikePost = () => {
  const [mutate, { loading }] = useMutation(LikePostDocument, {
    update(cache, { data }) {
      const likeCount = data?.likePost.like.post.likeCount ?? 0;
      cache.modify({
        fields: {
          posts(existing = []) {
            return existing.map(post => 
              post.id === data?.likePost.like.post.id
                ? { ...post, likeCount }
                : post
            );
          },
        },
      });
    },
  });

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

export const useCommentOnPost = () => {
  const [mutate, { loading }] = useMutation(CommentOnPostDocument);

  const comment = async (postId: string, content: string) => {
    try {
      const result = await mutate({
        variables: { postId, content },
        update(cache, { data }) {
          // Add comment to cache
          cache.modify({
            fields: {
              post(existing) {
                return {
                  ...existing,
                  comments: [...existing.comments, data?.commentOnPost.comment],
                };
              },
            },
          });
        },
      });
      return { success: true, comment: result.data?.commentOnPost.comment };
    } catch (err) {
      return { success: false, error: err };
    }
  };

  return { comment, loading };
};
```

### Real-Time Hooks

```typescript
// src/hooks/useRealTime.ts
import { useSubscription, useQuery } from '@apollo/client';
import { 
  OnPostEngagedDocument,
  OnNotificationDocument,
  OnCampaignMetricsDocument 
} from '@/generated';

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

export const useNotifications = () => {
  const token = localStorage.getItem('token');
  const { data, loading } = useSubscription(OnNotificationDocument, {
    skip: !token,
  });

  return {
    notification: data?.notificationReceived,
    loading,
  };
};

export const useCampaignMetrics = (campaignId: string) => {
  const { data, loading } = useSubscription(OnCampaignMetricsDocument, {
    variables: { campaignId },
    skip: !campaignId,
  });

  return {
    metrics: data?.campaignMetricsUpdated,
    loading,
  };
};
```

---

## Part 3: Context & Provider

### Apollo Provider Setup

```typescript
// src/providers/ApolloProvider.tsx
'use client';

import { ReactNode } from 'react';
import { ApolloProvider as BaseApolloProvider } from '@apollo/client';
import { apolloClient } from '@/api/apollo-client';

export function ApolloProvider({ children }: { children: ReactNode }) {
  return (
    <BaseApolloProvider client={apolloClient}>
      {children}
    </BaseApolloProvider>
  );
}
```

### App-Level Integration (Next.js 13+)

```typescript
// app/layout.tsx
import { ApolloProvider } from '@/providers/ApolloProvider';

export default function RootLayout({ children }) {
  return (
    <html>
      <body>
        <ApolloProvider>
          {children}
        </ApolloProvider>
      </body>
    </html>
  );
}
```

---

## Part 4: Component Examples

### User Profile Component

```typescript
// src/components/UserProfile.tsx
'use client';

import { useUser, useUpdateUser } from '@/hooks/useUser';
import { useState } from 'react';

export function UserProfile({ userId }: { userId: string }) {
  const { user, loading, error } = useUser(userId);
  const { updateUser, loading: updating } = useUpdateUser();
  const [bio, setBio] = useState(user?.bio ?? '');

  if (loading) return <div>Loading...</div>;
  if (error) return <div>Error: {error.message}</div>;
  if (!user) return <div>User not found</div>;

  const handleSaveBio = async () => {
    const result = await updateUser({
      bio,
    });
    
    if (result.success) {
      console.log('Bio updated');
    }
  };

  return (
    <div className="user-profile">
      <img src={user.avatar} alt={user.username} className="avatar" />
      <h1>{user.username}</h1>
      <p>{user.email}</p>
      
      <textarea
        value={bio}
        onChange={(e) => setBio(e.target.value)}
        placeholder="Bio"
      />
      <button onClick={handleSaveBio} disabled={updating}>
        {updating ? 'Saving...' : 'Save'}
      </button>

      <div className="stats">
        <span>{user.followerCount} followers</span>
        <span>{user.followingCount} following</span>
      </div>
    </div>
  );
}
```

### Post Feed Component

```typescript
// src/components/PostFeed.tsx
'use client';

import { useUsers, usePost } from '@/hooks';
import { usePostEngagement } from '@/hooks/useRealTime';
import { useState } from 'react';

export function PostFeed() {
  const { posts, loading, loadMore, hasMore } = useUsers(20);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  
  const { post, refetch: refetchPost } = usePost(selectedPostId ?? '');
  const { engagement } = usePostEngagement(selectedPostId ?? '');

  return (
    <div className="post-feed">
      {loading ? (
        <div>Loading posts...</div>
      ) : (
        <>
          {posts.map(post => (
            <PostCard
              key={post.id}
              post={post}
              isSelected={selectedPostId === post.id}
              onSelect={() => setSelectedPostId(post.id)}
              engagement={
                selectedPostId === post.id ? engagement : undefined
              }
            />
          ))}
          
          {hasMore && (
            <button onClick={loadMore}>Load More</button>
          )}
        </>
      )}
    </div>
  );
}

function PostCard({ post, engagement, onSelect }) {
  return (
    <div className="post-card" onClick={onSelect}>
      <h3>{post.title}</h3>
      <p>{post.content}</p>
      
      <div className="engagement">
        <span>👍 {engagement?.count ?? post.likeCount}</span>
        <span>💬 {post.commentCount}</span>
      </div>
    </div>
  );
}
```

### Real-Time Metrics Dashboard

```typescript
// src/components/MetricsDashboard.tsx
'use client';

import { useCampaignMetrics } from '@/hooks/useRealTime';
import { useMemo } from 'react';

export function MetricsDashboard({ campaignId }: { campaignId: string }) {
  const { metrics, loading } = useCampaignMetrics(campaignId);

  const engagement = useMemo(() => {
    if (!metrics) return 0;
    return ((metrics.clicks / metrics.impressions) * 100).toFixed(2);
  }, [metrics]);

  return (
    <div className="metrics-dashboard">
      <h2>Campaign Metrics (Live)</h2>
      
      {loading ? (
        <div>Connecting to real-time updates...</div>
      ) : (
        <>
          <MetricCard label="Impressions" value={metrics?.impressions} />
          <MetricCard label="Clicks" value={metrics?.clicks} />
          <MetricCard label="Engagement" value={`${engagement}%`} />
          <LastUpdated timestamp={metrics?.timestamp} />
        </>
      )}
    </div>
  );
}

function MetricCard({ label, value }) {
  return (
    <div className="metric-card">
      <h3>{label}</h3>
      <p className="value">{value?.toLocaleString()}</p>
    </div>
  );
}
```

---

## Part 5: Error Handling Utilities

### Custom Error Handler

```typescript
// src/api/error-handler.ts
import type { ApolloError } from '@apollo/client';

export class GraphQLError extends Error {
  constructor(
    public code: string,
    public statusCode?: number,
    public fieldErrors?: Array<{ field: string; message: string }>
  ) {
    super(code);
    this.name = 'GraphQLError';
  }
}

export function handleApolloError(error: ApolloError): GraphQLError {
  const graphQLError = error.graphQLErrors?.[0];
  const networkError = error.networkError;

  if (graphQLError) {
    return new GraphQLError(
      graphQLError.extensions?.code as string,
      graphQLError.extensions?.statusCode as number,
      graphQLError.extensions?.fieldErrors as any
    );
  }

  if (networkError) {
    return new GraphQLError(
      'NETWORK_ERROR',
      (networkError as any).status
    );
  }

  return new GraphQLError('UNKNOWN_ERROR');
}

// Usage in hooks
export const useSafeQuery = (query: any, options: any) => {
  const { data, loading, error: apolloError } = useQuery(query, options);
  
  const error = apolloError ? handleApolloError(apolloError) : null;

  return { data, loading, error };
};
```

---

## Part 6: Caching Strategies

### Fragment Caching

```typescript
// src/api/fragments.ts
import { gql } from '@apollo/client';

export const USER_FRAGMENT = gql`
  fragment UserFields on User {
    id
    username
    avatar
    bio
    followerCount
  }
`;

export const POST_FRAGMENT = gql`
  fragment PostFields on Post {
    id
    title
    content
    author {
      ...UserFields
    }
    likeCount
    commentCount
    createdAt
  }
  ${USER_FRAGMENT}
`;
```

### Cache Modification Helpers

```typescript
// src/api/cache-helpers.ts
import { apolloClient } from './apollo-client';

export const addToFeed = (post: any) => {
  apolloClient.cache.modify({
    fields: {
      posts(existing = []) {
        return [post, ...existing];
      },
    },
  });
};

export const updatePostLikes = (postId: string, count: number) => {
  apolloClient.cache.modify({
    fields: {
      post(existing) {
        return existing.id === postId
          ? { ...existing, likeCount: count }
          : existing;
      },
    },
  });
};

export const invalidateUserCache = (userId: string) => {
  apolloClient.cache.modify({
    fields: {
      user(existing, { DELETE }) {
        return existing?.id === userId ? DELETE : existing;
      },
    },
  });
};
```

---

## Part 7: Testing Setup

### Jest & Apollo MockedProvider

```typescript
// src/__tests__/hooks.test.tsx
import { renderHook, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import { GetUserDocument } from '@/generated';
import { useUser } from '@/hooks/useUser';

const mocks = [
  {
    request: {
      query: GetUserDocument,
      variables: { id: 'user-123' },
    },
    result: {
      data: {
        user: {
          id: 'user-123',
          username: 'john',
          email: 'john@example.com',
          avatar: 'https://example.com/avatar.jpg',
        },
      },
    },
  },
];

describe('useUser', () => {
  it('fetches user data', async () => {
    const { result } = renderHook(() => useUser('user-123'), {
      wrapper: ({ children }) => (
        <MockedProvider mocks={mocks}>
          {children}
        </MockedProvider>
      ),
    });

    expect(result.current.loading).toBe(true);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toEqual({
      id: 'user-123',
      username: 'john',
      email: 'john@example.com',
      avatar: 'https://example.com/avatar.jpg',
    });
  });
});
```

---

## Part 8: Performance Monitoring

### Apollo DevTools Integration

```typescript
// Automatic in development when connectToDevTools: true
// Access via: https://www.apollographql.com/docs/devtools

// Manual performance tracking
import { onCacheWrite } from '@apollo/client/cache';

apolloClient.cache.onCacheWrite(data => {
  performance.mark('apollo-cache-write');
  performance.measure('apollo-cache-write', 'apolloStart');
});
```

### Custom Metrics

```typescript
// src/api/metrics.ts
import { gql } from '@apollo/client';

let operationCount = 0;
let totalLatency = 0;

export const trackOperation = (operationName: string, duration: number) => {
  operationCount++;
  totalLatency += duration;
  
  if (operationCount % 100 === 0) {
    console.log(`Avg latency: ${(totalLatency / operationCount).toFixed(2)}ms`);
  }
  
  // Send to analytics
  if (window.gtag) {
    gtag('event', 'graphql_operation', {
      operation_name: operationName,
      duration_ms: duration,
    });
  }
};
```

---

Related: [CLIENT_SDK_GENERATION.md](CLIENT_SDK_GENERATION.md), [MOBILE_SDK_SETUP.md](MOBILE_SDK_SETUP.md)
