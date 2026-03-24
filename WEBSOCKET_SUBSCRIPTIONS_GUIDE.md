# WebSocket Subscriptions & Real-Time Updates

## Overview

WebSocket subscriptions enable real-time updates for ViralVine's collaborative features:
- Live post engagement (likes, comments appearing instantly)
- Real-time notifications (follows, mentions, comments)
- Collaborative editing (multiple users editing campaign simultaneously)
- Live analytics dashboards (metrics updating in real-time)
- Activity feeds (new posts appearing as they're published)

---

## Architecture

```
┌──────────────────────────────────────────────────────┐
│             Client Application                        │
│  (Web: React, Mobile: React Native)                  │
│      ApolloClient + useSubscription hook             │
└────────────────┬─────────────────────────────────────┘
                 │ WebSocket handshake (HTTP upgrade)
                 ↓
┌──────────────────────────────────────────────────────┐
│         Apollo Server (Node.js)                       │
│  ├─ WebSocket server (graphql-ws protocol)           │
│  ├─ Connection manager (1000s concurrent)            │
│  └─ Message router                                   │
└────────────┬──────────────────────┬─────────────────┘
             │                      │
             ↓ Redis Pub/Sub         ↓
         ┌─────────────┐        Event Queue
         │ Redis Node  │
         │   Broker    │
         └─────────────┘
             │ Broadcast to all connected clients
             ↓
     ┌─────────────────┐
     │ Other Clients   │
     └─────────────────┘
```

---

## Part 1: GraphQL Subscription Definitions

### Subscription Schema

```graphql
type Subscription {
  # Post engagement
  postEngaged(postId: ID!): PostEngagement!
  postCommented(postId: ID!): Comment!
  postLiked(postId: ID!): Like!
  postUpdated(postId: ID!): Post!
  postDeleted(postId: ID!): ID!
  
  # Notifications
  notificationReceived: Notification!
  userMentioned(userId: ID!): Mention!
  userFollowed(userId: ID!): User!
  
  # Live analytics
  campaignMetricsUpdated(campaignId: ID!): CampaignMetrics!
  postMetricsUpdated(postId: ID!): PostMetrics!
  
  # Real-time activity
  userPresence(campaignId: ID!): PresenceUpdate!
  
  # Collaborative editing
  campaignEdited(campaignId: ID!): EditEvent!
}

type PostEngagement {
  postId: ID!
  type: EngagementType!
  user: User!
  count: Int!
  timestamp: DateTime!
}

enum EngagementType {
  LIKE
  COMMENT
  SHARE
  VIEW
}

type Like {
  id: ID!
  post: Post!
  user: User!
  createdAt: DateTime!
}

type Notification {
  id: ID!
  type: NotificationType!
  actor: User!
  target: NotificationTarget!
  read: Boolean!
  createdAt: DateTime!
}

enum NotificationType {
  POST_LIKED
  POST_COMMENTED
  USER_FOLLOWED
  USER_MENTIONED
  CAMPAIGN_SHARED
  COMMENT_REPLIED
}

union NotificationTarget = Post | Campaign | User | Comment

type Mention {
  id: ID!
  content: String!
  author: User!
  post: Post!
  createdAt: DateTime!
}

type CampaignMetrics {
  campaignId: ID!
  impressions: Int!
  clicks: Int!
  engagementRate: Float!
  timestamp: DateTime!
}

type PostMetrics {
  postId: ID!
  likes: Int!
  comments: Int!
  shares: Int!
  views: Int!
  timestamp: DateTime!
}

type PresenceUpdate {
  userId: ID!
  campaignId: ID!
  status: PresenceStatus!
  lastSeen: DateTime!
}

enum PresenceStatus {
  ACTIVE
  IDLE
  OFFLINE
}

type EditEvent {
  campaignId: ID!
  userId: ID!
  field: String!
  oldValue: String
  newValue: String
  timestamp: DateTime!
}
```

---

## Part 2: Apollo Server Setup with WebSockets

### Installation

```bash
npm install @apollo/server graphql-ws ws graphql-subscriptions
npm install redis ioredis      # For pub/sub across servers
npm install uuid               # For connection tracking
```

### Server Configuration

```javascript
// apollo-server.js
const { ApolloServer, gql } = require('@apollo/server');
const { expressMiddleware } = require('@apollo/server/express4');
const { WebSocketServer } = require('ws');
const { useServer } = require('graphql-ws/lib/use/ws');
const http = require('http');
const express = require('express');
const { RedisPubSub } = require('graphql-subscriptions').RedisPubSub;

const app = express();
const httpServer = http.createServer(app);

// Redis Pub/Sub for multi-server broadcasting
const pubsub = new RedisPubSub({
  connection: {
    host: 'redis-cluster',
    port: 6379,
    retryStrategy: () => 100,
  },
});

// WebSocket server
const wsServer = new WebSocketServer(
  { server: httpServer, path: '/graphql' },
  { noServer: false }
);

// Schema with subscriptions
const typeDefs = gql`
  type Query {
    hello: String
  }
  
  type Subscription {
    postEngaged(postId: ID!): PostEngagement!
    postCommented(postId: ID!): Comment!
    notificationReceived: Notification!
  }
  
  # ... other types
`;

const resolvers = {
  Subscription: {
    postEngaged: {
      subscribe: (root, { postId }, context) => {
        // Subscribe to channel: post:123:engaged
        return pubsub.asyncIterator([`post:${postId}:engaged`]);
      },
      resolve: (payload) => payload,
    },
    
    postCommented: {
      subscribe: (root, { postId }, context) => {
        return pubsub.asyncIterator([`post:${postId}:commented`]);
      },
      resolve: (payload) => payload,
    },
    
    notificationReceived: {
      subscribe: (root, args, context) => {
        // Authenticated: only receive notifications for current user
        const userId = context.user?.id;
        if (!userId) throw new Error('Unauthorized');
        
        return pubsub.asyncIterator([`user:${userId}:notifications`]);
      },
      resolve: (payload) => payload,
    },
  },
};

// Apollo Server setup
const server = new ApolloServer({
  typeDefs,
  resolvers,
  context: async ({ req }) => {
    return {
      user: await authenticateUser(req),
      pubsub, // Make pubsub available in context
    };
  },
  formatError: (error) => ({
    message: error.message,
    code: error.extensions?.code,
  }),
});

// Use WebSocket server with apollo
useServer(
  {
    schema: server.schema,
    onConnect: async (ctx) => {
      const token = ctx.connectionParams?.token;
      const user = await authenticateToken(token);
      
      if (!user) {
        throw new Error('Unauthorized');
      }
      
      console.log(`✓ WebSocket connected: user=${user.id}`);
      return { user };
    },
    onDisconnect: (ctx, code, reason) => {
      const userId = ctx.user?.id;
      console.log(`✗ WebSocket disconnected: user=${userId}`);
      
      // Optional: publish presence offline event
      pubsub.publish(`user:${userId}:presence`, {
        presenceUpdate: {
          userId,
          status: 'OFFLINE',
          lastSeen: new Date(),
        },
      });
    },
  },
  wsServer
);

// Start server
async function startServer() {
  await server.start();
  app.use(
    '/graphql',
    express.json(),
    expressMiddleware(server)
  );

  httpServer.listen(4000, () => {
    console.log('🚀 GraphQL server running at http://localhost:4000/graphql');
    console.log('🔄 WebSocket subscriptions at ws://localhost:4000/graphql');
  });
}

startServer();
```

---

## Part 3: Publishing Events from Mutations

### Mutation with Event Publishing

```javascript
const resolvers = {
  Mutation: {
    // Like a post
    likePost: async (root, { postId }, context) => {
      const { user, pubsub } = context;
      if (!user) throw new Error('Unauthorized');
      
      // Database transaction
      const like = await db.query(
        `INSERT INTO likes (post_id, user_id, created_at) 
         VALUES ($1, $2, NOW()) 
         RETURNING *`,
        [postId, user.id]
      );
      
      // Update post like count (for real-time metrics)
      const postMetrics = await db.query(
        `UPDATE posts 
         SET like_count = like_count + 1, 
             updated_at = NOW()
         WHERE id = $1 
         RETURNING like_count`,
        [postId]
      );
      
      // Publish to Redis (broadcast to all connected clients)
      await pubsub.publish(`post:${postId}:engaged`, {
        postEngaged: {
          postId,
          type: 'LIKE',
          user,
          count: postMetrics[0].like_count,
          timestamp: new Date(),
        },
      });
      
      // Publish metrics update
      await pubsub.publish(`post:${postId}:metrics`, {
        postMetricsUpdated: {
          postId,
          likes: postMetrics[0].like_count,
          comments: await getCommentCount(postId),
          shares: await getShareCount(postId),
          views: await getViewCount(postId),
          timestamp: new Date(),
        },
      });
      
      // Notify post owner if it's not the liker
      const post = await db.query('SELECT owner_id FROM posts WHERE id = $1', [postId]);
      if (post[0].owner_id !== user.id) {
        await pubsub.publish(`user:${post[0].owner_id}:notifications`, {
          notificationReceived: {
            id: generateId(),
            type: 'POST_LIKED',
            actor: user,
            target: await loadPost(postId),
            read: false,
            createdAt: new Date(),
          },
        });
      }
      
      return like;
    },
    
    // Comment on post
    commentOnPost: async (root, { postId, content }, context) => {
      const { user, pubsub } = context;
      if (!user) throw new Error('Unauthorized');
      
      const comment = await db.query(
        `INSERT INTO comments (post_id, user_id, content, created_at)
         VALUES ($1, $2, $3, NOW())
         RETURNING *`,
        [postId, user.id, content]
      );
      
      // Publish new comment
      await pubsub.publish(`post:${postId}:commented`, {
        postCommented: {
          id: comment[0].id,
          content: comment[0].content,
          author: user,
          post: await loadPost(postId),
          createdAt: comment[0].created_at,
        },
      });
      
      // Update comment count
      const commentCount = await db.query(
        `SELECT COUNT(*) FROM comments WHERE post_id = $1`,
        [postId]
      );
      
      await pubsub.publish(`post:${postId}:metrics`, {
        postMetricsUpdated: {
          postId,
          comments: commentCount[0].count,
          // ... other metrics
        },
      });
      
      return comment[0];
    },
  },
};
```

---

## Part 4: React Client Usage

### Apollo Client Setup

```javascript
// apollo-client.js
import { ApolloClient, InMemoryCache, split, HttpLink } from '@apollo/client';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { createClient } from 'graphql-ws';
import { getMainDefinition } from '@apollo/client/utilities';

const httpLink = new HttpLink({
  uri: 'https://api.viralvine.io/graphql',
  credentials: 'include',
});

// WebSocket link for subscriptions
const wsLink = new GraphQLWsLink(
  createClient({
    url: 'wss://api.viralvine.io/graphql',
    connectionParams: async () => {
      const token = localStorage.getItem('token');
      return {
        token,
      };
    },
    // Automatic reconnection
    retryAttempts: 5,
    shouldRetry: () => true,
    keepalive: 30_000, // Ping/pong every 30s
  })
);

// Use WebSocket for subscriptions, HTTP for queries/mutations
const splitLink = split(
  ({ query }) => {
    const definition = getMainDefinition(query);
    return (
      definition.kind === 'OperationDefinition' &&
      definition.operation === 'subscription'
    );
  },
  wsLink,
  httpLink
);

export const client = new ApolloClient({
  link: splitLink,
  cache: new InMemoryCache(),
});
```

### React Hooks

```javascript
// hooks/usePostSubscription.js
import { useSubscription, gql } from '@apollo/client';

const POST_ENGAGEMENT_SUBSCRIPTION = gql`
  subscription OnPostEngaged($postId: ID!) {
    postEngaged(postId: $postId) {
      postId
      type
      user {
        id
        username
        avatar
      }
      count
      timestamp
    }
  }
`;

export const usePostEngagement = (postId) => {
  const { data, loading, error } = useSubscription(
    POST_ENGAGEMENT_SUBSCRIPTION,
    {
      variables: { postId },
      onData: (data) => {
        // Update UI when new event arrives
        console.log('New engagement:', data);
      },
    }
  );

  return {
    engagement: data?.postEngaged,
    loading,
    error,
  };
};

// Component usage
function PostCard({ post }) {
  const { engagement } = usePostEngagement(post.id);
  const [likeCount, setLikeCount] = useState(post.likeCount);

  // Update like count when subscription receives event
  useEffect(() => {
    if (engagement?.type === 'LIKE') {
      setLikeCount(engagement.count);
    }
  }, [engagement]);

  return (
    <div>
      <h2>{post.title}</h2>
      <p>Likes: {likeCount}</p>
      {engagement && (
        <div className="notification">
          {engagement.user.username} liked this post
        </div>
      )}
    </div>
  );
}
```

### Real-Time Metrics Dashboard

```javascript
// components/LiveMetrics.js
import { useSubscription, gql } from '@apollo/client';

const CAMPAIGN_METRICS_SUBSCRIPTION = gql`
  subscription OnCampaignMetrics($campaignId: ID!) {
    campaignMetricsUpdated(campaignId: $campaignId) {
      campaignId
      impressions
      clicks
      engagementRate
      timestamp
    }
  }
`;

function LiveMetrics({ campaignId, initialMetrics }) {
  const [metrics, setMetrics] = useState(initialMetrics);
  const { data } = useSubscription(CAMPAIGN_METRICS_SUBSCRIPTION, {
    variables: { campaignId },
  });

  useEffect(() => {
    if (data?.campaignMetricsUpdated) {
      setMetrics(data.campaignMetricsUpdated);
    }
  }, [data]);

  return (
    <div className="metrics-board">
      <MetricCard label="Impressions" value={metrics.impressions} />
      <MetricCard label="Clicks" value={metrics.clicks} />
      <MetricCard label="Engagement Rate" value={`${metrics.engagementRate}%`} />
      <UpdatedAt timestamp={metrics.timestamp} />
    </div>
  );
}
```

---

## Part 5: Deployment & Scaling

### Kubernetes Deployment

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: graphql-subscriptions-server
spec:
  replicas: 2  # Multiple servers for HA
  selector:
    matchLabels:
      app: graphql-server
  template:
    metadata:
      labels:
        app: graphql-server
    spec:
      containers:
      - name: apollo-server
        image: viralvine/graphql-server:1.0.0
        ports:
        - containerPort: 4000  # GraphQL/HTTP
        - containerPort: 4000  # WebSocket (same port)
        env:
        - name: REDIS_HOST
          value: redis-cluster
        - name: JWT_SECRET
          valueFrom:
            secretKeyRef:
              name: graphql-secrets
              key: jwt-secret
        resources:
          requests:
            memory: 512Mi
            cpu: 250m
          limits:
            memory: 1Gi
            cpu: 500m
        readinessProbe:
          httpGet:
            path: /health
            port: 4000
          initialDelaySeconds: 10
          periodSeconds: 5
        livenessProbe:
          httpGet:
            path: /health
            port: 4000
          initialDelaySeconds: 30
          periodSeconds: 10
```

### Load Balancing WebSockets

```yaml
apiVersion: v1
kind: Service
metadata:
  name: graphql-service
spec:
  type: LoadBalancer
  selector:
    app: graphql-server
  ports:
  - name: http
    port: 80
    targetPort: 4000
    protocol: TCP
  - name: https
    port: 443
    targetPort: 4000
    protocol: TCP
  sessionAffinity: ClientIP  # Sticky sessions for WebSocket
  sessionAffinityConfig:
    clientIP:
      timeoutSeconds: 10800  # 3 hours
```

---

## Part 6: Monitoring & Debugging

### Connection Metrics

```javascript
// metrics.js
const prometheus = require('prom-client');

const wsConnections = new prometheus.Gauge({
  name: 'graphql_ws_connections_active',
  help: 'Active WebSocket connections',
});

const wsMessagesReceived = new prometheus.Counter({
  name: 'graphql_ws_messages_received_total',
  help: 'Total WebSocket messages received',
});

const wsMessagesSent = new prometheus.Counter({
  name: 'graphql_ws_messages_sent_total',
  help: 'Total WebSocket messages sent',
});

const subscriptionErrors = new prometheus.Counter({
  name: 'graphql_subscription_errors_total',
  help: 'Total subscription errors',
  labelNames: ['error_type'],
});

export default {
  wsConnections,
  wsMessagesReceived,
  wsMessagesSent,
  subscriptionErrors,
};
```

### Debugging

```javascript
// Enable debug logging
process.env.DEBUG = 'apollo:*,graphql-ws:*';

const server = new ApolloServer({
  // ...
  plugins: {
    async serverWillStart() {
      console.log('Apollo Server starting...');
    },
    async didResolveOperation({ operationName, request }) {
      console.log(`Operation: ${operationName}`);
    },
  },
});
```

---

## Performance Considerations

| Consideration | Approach |
|---|---|
| **Per-Connection Memory** | ~100KB (connection state, subscriptions) |
| **Redis Pub/Sub Overhead** | 1-5ms per published message |
| **Max Concurrent Connections** | 10,000+ per server (depends on hardware) |
| **Message Throughput** | 100,000+ msg/sec (depends on complexity) |
| **Latency (P95)** | 50-200ms (from publish to client delivery) |

---

Related: [GRAPHQL_API_GUIDE.md](GRAPHQL_API_GUIDE.md), [QUERY_OPTIMIZATION.md](QUERY_OPTIMIZATION.md)
