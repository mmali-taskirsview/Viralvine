# Phase 12: Advanced Features - GraphQL API & Real-Time Subscriptions

**Phase 12 Overview**
Building on the production infrastructure from Phases 8-11, Phase 12 adds advanced API capabilities including GraphQL with subscriptions, real-time updates via WebSockets, distributed caching, and intelligent query optimization.

**Objectives**:
- Apollo GraphQL server with schema stitching
- WebSocket subscriptions for real-time updates
- Distributed query caching with invalidation
- Advanced performance monitoring
- Typed API clients (TypeScript, React, mobile)

---

## Part 1: GraphQL API Architecture

### Why GraphQL for ViralVine?

**Problems with REST API**:
- Over-fetching: Client requests `/users/123` gets entire user object, doesn't need birthdate
- Under-fetching: Displaying user + posts requires 2 requests, causes N+1 problem
- Version management: API v1, v2, v3 fragmentation
- Client coupling: Server changes force client updates

**GraphQL Solutions**:
- **Exact Data**: Client specifies exactly what fields needed (50% bandwidth reduction)
- **Single Endpoint**: `/graphql` handles all queries, mutations, subscriptions
- **Strong Typing**: Schema defines all operations, enables code generation
- **Real-time**: WebSocket subscriptions for live updates
- **DX**: Apollo DevTools, GraphQL Playground for exploration

### Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Client Application                        │
│  (Web: Apollo Client, Mobile: Apollo iOS/Android)           │
└──────────────────────┬──────────────────────────────────────┘
                       │ GraphQL Queries/Mutations/Subscriptions
                       ↓
┌─────────────────────────────────────────────────────────────┐
│                  Apollo GraphQL Gateway                      │
│  ├─ Schema composition (federated types)                    │
│  ├─ Authentication middleware                               │
│  ├─ Rate limiting (per user: 1000 ops/min)                 │
│  ├─ Query cost analysis (complexity budgeting)              │
│  └─ Request logging & tracing (OpenTelemetry)              │
└──────────────────────┬──────────────────────────────────────┘
                       │
        ┌──────────────┼──────────────┐
        ↓              ↓              ↓
    ┌──────────┐  ┌─────────┐  ┌──────────┐
    │ Backend  │  │ Rust    │  │ Search   │
    │ Subgraph │  │ Subgraph│  │Subgraph  │
    │ (Node.js)│  │(Actix)  │  │(Elastic) │
    │ Port 4001│  │Port4002 │  │Port 4003 │
    └──────────┘  └─────────┘  └──────────┘
        │              │              │
    ┌───┴──────┬───────┴──┬─────────┬─┴────┐
    ↓          ↓          ↓         ↓      ↓
  Cache    Database  Cache      Cache    Index
  (Redis)  (Postgres)(Redis)   (Redis) (Elastic)
```

### Core Technologies

```yaml
Backend Gateway (Node.js):
  - Apollo Server 4
  - Apollo Federation (composition)
  - Express.js (underlying HTTP)
  - DataLoader (N+1 prevention)
  - Graphql-Middleware (auth, logging)

Schema Composition:
  - Backend Subgraph: Users, Campaigns, Posts
  - Rust Subgraph: Analytics, Reports
  - Search Subgraph: Full-text search

Caching Strategy:
  - Apollo Cache Control directives (HTTP cache headers)
  - Redis for distributed cache (60-300s TTL)
  - Fragment caching (partial query results)
  - Cache invalidation (publish-subscribe)

Real-time (WebSocket):
  - Apollo Subscriptions (graphql-ws)
  - Socket.io fallback (for older clients)
  - Redis Pub/Sub (multi-server broadcasting)
  - Automatic reconnection + backoff

Monitoring:
  - Apollo Studio (usage tracking, performance)
  - OpenTelemetry (distributed tracing)
  - Custom resolvers instrumentation
  - Error tracking (Sentry)
```

---

## Part 2: GraphQL Schema Design

### User & Authentication Schema

```graphql
# User Types
type User {
  id: ID!
  email: String! @auth(requires: SELF_OR_ADMIN)
  username: String!
  displayName: String
  avatar: String
  bio: String
  createdAt: DateTime!
  updatedAt: DateTime!
  
  # Connections (avoid N+1 via DataLoader)
  posts(first: 10, after: String): PostConnection!
  followers(first: 10): UserConnection!
  following(first: 10): UserConnection!
  campaigns(first: 20): CampaignConnection!
  
  # Aggregations
  stats: UserStats!
}

type UserStats {
  totalPosts: Int!
  totalFollowers: Int!
  totalFollowing: Int!
  totalEngagement: Float!
}

# Cursor-based pagination
type UserConnection {
  edges: [UserEdge!]!
  pageInfo: PageInfo!
}

type UserEdge {
  cursor: String!
  node: User!
}

type PageInfo {
  hasNextPage: Boolean!
  hasPreviousPage: Boolean!
  startCursor: String
  endCursor: String
}

# Authentication
type AuthPayload {
  token: String!
  refreshToken: String!
  user: User!
}

input LoginInput {
  email: String!
  password: String!
}

type Query {
  # Current user
  me: User @auth(requires: USER)
  
  # User lookup
  user(id: ID!): User
  userByUsername(username: String!): User
  
  # Batch queries (avoid N+1)
  users(ids: [ID!]!): [User!]!
  
  # Search
  searchUsers(query: String!, first: 10): UserConnection!
}

type Mutation {
  login(input: LoginInput!): AuthPayload!
  logout: Boolean!
  updateProfile(input: UpdateProfileInput!): User!
  followUser(userId: ID!): User!
  unfollowUser(userId: ID!): User!
}

type Subscription {
  # Real-time user updates
  userUpdated(userId: ID!): User!
  userFollowed: User!
  userUnfollowed: User!
}
```

### Campaign & Post Schema

```graphql
type Campaign {
  id: ID!
  title: String!
  description: String
  owner: User!
  status: CampaignStatus!
  createdAt: DateTime!
  publishedAt: DateTime
  
  # Connections
  posts(first: 20, after: String): PostConnection!
  analytics(period: AnalyticsPeriod!): CampaignAnalytics!
  
  # Aggregated data (cached)
  stats: CampaignStats!
}

enum CampaignStatus {
  DRAFT
  SCHEDULED
  PUBLISHED
  PAUSED
  ARCHIVED
}

type CampaignStats {
  totalPosts: Int!
  totalEngagement: Float!
  avgEngagementRate: Float!
  totalReach: Int!
}

type CampaignAnalytics {
  date: DateTime!
  impressions: Int!
  clicks: Int!
  conversions: Int!
  revenue: Float!
}

type Post {
  id: ID!
  title: String!
  content: String!
  campaign: Campaign!
  status: PostStatus!
  createdAt: DateTime!
  publishedAt: DateTime
  
  # Connections
  comments(first: 50): CommentConnection!
  likes(first: 10): UserConnection!
  
  # Stats (denormalized, cached)
  stats: PostStats!
}

type PostStats {
  likeCount: Int!
  commentCount: Int!
  shareCount: Int!
  viewCount: Int!
  engagementRate: Float!
}

type Comment {
  id: ID!
  content: String!
  author: User!
  post: Post!
  createdAt: DateTime!
  updatedAt: DateTime!
  
  # Replies
  replies(first: 10): CommentConnection!
}

type Query {
  # Posts
  post(id: ID!): Post
  posts(first: 20, after: String): PostConnection!
  
  # Campaigns
  campaign(id: ID!): Campaign
  campaigns(first: 20, status: CampaignStatus): CampaignConnection!
  
  # Comments
  comments(postId: ID!, first: 50): CommentConnection!
}

type Mutation {
  # Campaigns
  createCampaign(input: CreateCampaignInput!): Campaign!
  updateCampaign(id: ID!, input: UpdateCampaignInput!): Campaign!
  publishCampaign(id: ID!): Campaign!
  
  # Posts
  createPost(input: CreatePostInput!): Post!
  updatePost(id: ID!, input: UpdatePostInput!): Post!
  deletePost(id: ID!): Boolean!
  
  # Engagement
  likePost(postId: ID!): Post!
  unlikePost(postId: ID!): Post!
  commentOnPost(postId: ID!, content: String!): Comment!
}

type Subscription {
  # Real-time updates
  postCreated(campaignId: ID!): Post!
  postUpdated(postId: ID!): Post!
  
  # Live stats
  campaignStatsUpdated(campaignId: ID!): CampaignAnalytics!
  postEngagementUpdated(postId: ID!): PostStats!
}
```

### Search & Analytics Schema

```graphql
type SearchResult {
  __typename: String!  # User, Post, Campaign, Comment
  id: ID!
  relevance: Float!
  snippet: String
}

type SearchConnection {
  edges: [SearchEdge!]!
  pageInfo: PageInfo!
  facets: [SearchFacet!]!
}

type SearchFacet {
  name: String!
  values: [FacetValue!]!
}

type FacetValue {
  label: String!
  count: Int!
  selected: Boolean!
}

enum AnalyticsPeriod {
  LAST_7_DAYS
  LAST_30_DAYS
  LAST_90_DAYS
  CUSTOM
}

type AnalyticsMetric {
  label: String!
  value: Float!
  change: Float!  # % change from previous period
  trend: [DataPoint!]!
}

type DataPoint {
  date: DateTime!
  value: Float!
}

type Query {
  # Full-text search (Elasticsearch)
  search(query: String!, first: 20, after: String, filters: SearchFilters): SearchConnection!
  
  # Analytics
  analytics(period: AnalyticsPeriod!, start: DateTime, end: DateTime): UserAnalytics!
  campaignAnalytics(campaignId: ID!, period: AnalyticsPeriod!): CampaignAnalytics!
  
  # Trending
  trendingPosts(first: 10): [Post!]!
  trendingUsers(first: 10): [User!]!
}

type UserAnalytics {
  pageViews: AnalyticsMetric!
  engagementRate: AnalyticsMetric!
  followers: AnalyticsMetric!
  revenue: AnalyticsMetric!
  topPosts: [Post!]!
  topCampaigns: [Campaign!]!
}
```

---

## Part 3: Query Complexity & Cost Analysis

### Why Query Cost Analysis?

Prevent DoS attacks and resource exhaustion:

```graphql
# Expensive query (nested, multiple connections)
query ExpensiveQuery {
  user(id: "123") {
    posts(first: 100) {                    # 100 posts
      edges {
        node {
          comments(first: 100) {           # 10,000 comments
            edges {
              node {
                author {
                  followers(first: 100) {  # 1,000,000 users loaded!
                    edges {
                      node {
                        username
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

# Cost: 100 * 100 * 100 = 1,000,000 complexity units
# Without cost analysis: Could crash server
```

### Cost Configuration

```javascript
// apollo-server.js
const costAnalysis = require('graphql-cost-analysis');

const costs = {
  User: {
    posts: { complexity: 5, multipliers: ['first'] },           // 5 per post
    followers: { complexity: 3, multipliers: ['first'] },      // 3 per follower
    following: { complexity: 3, multipliers: ['first'] },     // 3 per following
  },
  Post: {
    comments: { complexity: 2, multipliers: ['first'] },       // 2 per comment
    likes: { complexity: 2, multipliers: ['first'] },          // 2 per like
  },
  Campaign: {
    posts: { complexity: 5, multipliers: ['first'] },          // 5 per post
    analytics: { complexity: 20 },                             // Heavy data aggregation
  },
};

// Limit: 10,000 complexity per query (adjust based on server capacity)
const server = new ApolloServer({
  schema,
  plugins: [
    {
      async requestDidStart() {
        return {
          async didResolveOperation({ request, document }) {
            const cost = costAnalysis.default(
              schema,
              document,
              costs
            );
            
            if (cost > REQUEST_COST_LIMIT) {
              throw new Error(
                `Query too expensive (cost: ${cost}, limit: ${REQUEST_COST_LIMIT})`
              );
            }
            
            // Track metrics
            metrics.graphql_query_cost_histogram.observe(cost);
          },
        };
      },
    },
  ],
});
```

### Rate Limiting by User

```javascript
// Rate limiting policy
const rateLimitPolicies = {
  free: {
    queriesPerMinute: 60,
    costPerMinute: 1000,
    maxCostPerQuery: 500,
  },
  pro: {
    queriesPerMinute: 500,
    costPerMinute: 10000,
    maxCostPerQuery: 5000,
  },
  enterprise: {
    queriesPerMinute: 5000,
    costPerMinute: 100000,
    maxCostPerQuery: 50000,
  },
};

// Middleware to enforce limits
const rateLimitMiddleware = async (resolve, root, args, context) => {
  const user = context.user;
  const policy = rateLimitPolicies[user?.tier || 'free'];
  
  const key = `rate:${user?.id}:${Date.now() / 60000 | 0}`;
  const current = await redis.incr(key);
  
  if (current > policy.queriesPerMinute) {
    throw new Error('Rate limit exceeded');
  }
  
  if (current === 1) {
    await redis.expire(key, 60);
  }
  
  return resolve(root, args, context);
};
```

---

## Part 4: DataLoader for N+1 Prevention

### The N+1 Problem

```graphql
query {
  posts(first: 100) {        # 1 query
    author {                 # 100 queries for 100 authors (N+1!)
      username
    }
  }
}
```

### DataLoader Solution

```javascript
// dataloaders.js
const DataLoader = require('dataloader');

// Batch load users (converts 100 queries → 1 query)
const userLoader = new DataLoader(async (userIds) => {
  // Database: SELECT * FROM users WHERE id IN ($1);
  const users = await db.query(
    'SELECT * FROM users WHERE id = ANY($1)',
    [userIds]
  );
  
  // Return in same order as requested IDs
  return userIds.map(id => users.find(u => u.id === id));
});

// Batch load posts
const postLoader = new DataLoader(async (postIds) => {
  const posts = await db.query(
    'SELECT * FROM posts WHERE id = ANY($1)',
    [postIds]
  );
  return postIds.map(id => posts.find(p => p.id === id));
});

// In resolvers
const resolvers = {
  Post: {
    author: (post, args, context) => {
      // Don't fetch directly; use DataLoader
      return context.loaders.user.load(post.author_id);
    },
  },
  User: {
    posts: async (user, { first = 10 }, context) => {
      // Batch load all posts for all users in this query
      const posts = await context.loaders.post.loadMany(user.post_ids);
      return {
        edges: posts.slice(0, first).map(p => ({ node: p })),
        pageInfo: { hasNextPage: posts.length > first },
      };
    },
  },
};

// Pass loaders via context
server.listen().then(({ url }) => {
  console.log(`GraphQL ready at ${url}`);
});

async function startServer() {
  const server = new ApolloServer({
    schema,
    context: async ({ req }) => {
      return {
        user: await authenticateUser(req),
        loaders: {
          user: userLoader,
          post: postLoader,
          // ... other loaders
        },
      };
    },
  });
}
```

### Results

```
Without DataLoader (N+1):
- GET /posts: 1 query
- For each post, GET author: 100 queries
- Total: 101 database queries (SLOW!)

With DataLoader (Batch):
- Collect user IDs: [123, 124, 125, ...]
- Single batch query: SELECT * FROM users WHERE id IN ([...])
- Total: 2 database queries (FAST!)

Performance Improvement: 100 posts
- Without DataLoader: 2,000ms (100 sequential queries)
- With DataLoader: 50ms (1 batch query + overhead)
- **Improvement: 40x faster**
```

---

## Part 5: Apollo Cache Control & Redis Caching

### HTTP Caching Headers

```graphql
# Schema directives
directive @cacheControl(maxAge: Int, scope: PRIVATE | PUBLIC) on FIELD_DEFINITION | OBJECT

type User @cacheControl(maxAge: 60, scope: PRIVATE) {
  id: ID!
  username: String! @cacheControl(maxAge: 3600, scope: PUBLIC)
  email: String! @cacheControl(maxAge: 0, scope: PRIVATE)  # Never cache
}

type Post @cacheControl(maxAge: 300, scope: PUBLIC) {
  id: ID!
  content: String! @cacheControl(maxAge: 3600)
}

type Query {
  # Public, cacheable for 1 hour
  post(id: ID!): Post @cacheControl(maxAge: 3600, scope: PUBLIC)
  
  # Private, cacheable client-side only for 5 mins
  me: User @cacheControl(maxAge: 300, scope: PRIVATE)
  
  # Never cache (real-time data)
  realtimeMetrics: Metrics @cacheControl(maxAge: 0)
}
```

### Redis Distributed Caching

```javascript
// redis-cache.js
const redis = require('redis');
const client = redis.createClient({
  host: 'redis-cluster',
  port: 6379,
  retry_strategy: (options) => {
    if (options.error?.code === 'ECONNREFUSED') {
      return new Error('Redis offline');
    }
    return Math.min(options.attempt * 100, 3000);
  },
});

class RedisCache {
  constructor(client) {
    this.client = client;
  }

  async get(key) {
    const data = await this.client.getAsync(key);
    return data ? JSON.parse(data) : null;
  }

  async set(key, value, ttl = 300) {
    await this.client.setexAsync(
      key,
      ttl,
      JSON.stringify(value)
    );
  }

  async invalidate(pattern) {
    const keys = await this.client.keysAsync(pattern);
    if (keys.length > 0) {
      await this.client.delAsync(keys);
    }
  }
}

const cache = new RedisCache(client);

// Use in resolvers
const resolvers = {
  Query: {
    post: async (root, { id }, context) => {
      const cacheKey = `post:${id}`;
      
      // Try cache first
      let post = await cache.get(cacheKey);
      if (post) {
        console.log(`✓ Cache hit: ${cacheKey}`);
        return post;
      }
      
      // If not cached, fetch from DB
      console.log(`✗ Cache miss: ${cacheKey}`);
      post = await db.query('SELECT * FROM posts WHERE id = $1', [id]);
      
      // Cache for 5 minutes
      await cache.set(cacheKey, post, 300);
      
      return post;
    },
    
    // Invalidation on mutation
    posts: async (root, { first = 20 }, context) => {
      const cacheKey = `posts:list:${first}`;
      let posts = await cache.get(cacheKey);
      
      if (!posts) {
        posts = await db.query(
          'SELECT * FROM posts ORDER BY created_at DESC LIMIT $1',
          [first]
        );
        await cache.set(cacheKey, posts, 60);
      }
      
      return posts;
    },
  },
  
  Mutation: {
    createPost: async (root, { input }, context) => {
      const post = await db.query(
        'INSERT INTO posts (...) RETURNING *',
        [...]
      );
      
      // Invalidate listing cache
      await cache.invalidate('posts:list:*');
      
      return post;
    },
  },
};
```

---

## Part 6: Error Handling & Validation

### Input Validation

```graphql
enum CampaignStatus {
  DRAFT
  SCHEDULED
  PUBLISHED
  PAUSED
  ARCHIVED
}

input CreateCampaignInput {
  title: String!
  description: String
  socialAccounts: [SocialAccount!]!
  scheduledDate: DateTime
}

input SocialAccount {
  platform: SocialPlatform!
  accountId: String!
  accessToken: String!  @secret # Marked as sensitive
}

enum SocialPlatform {
  FACEBOOK
  INSTAGRAM
  TWITTER
  LINKEDIN
  TIKTOK
}

type Mutation {
  createCampaign(input: CreateCampaignInput!): CreateCampaignPayload!
}

type CreateCampaignPayload {
  campaign: Campaign
  errors: [ValidationError!]
}

type ValidationError {
  field: String!
  message: String!
  code: ErrorCode!
}

enum ErrorCode {
  REQUIRED
  INVALID_FORMAT
  INVALID_ENUM
  INVALID_DATE
  TOO_LONG
  DUPLICATE
}
```

### Custom Error Formatting

```javascript
// error-formatter.js
const formatError = (error) => {
  const formatted = {
    message: error.message,
    extensions: {
      code: error.extensions?.code || 'INTERNAL_SERVER_ERROR',
    },
  };

  // Hide internal details in production
  if (process.env.NODE_ENV === 'production') {
    if (error.extensions?.code === 'INTERNAL_SERVER_ERROR') {
      formatted.message = 'An unexpected error occurred';
      
      // Log full error for debugging
      logger.error(error);
    }
  }

  // Add request ID for tracing
  if (error.context?.request?.id) {
    formatted.extensions.requestId = error.context.request.id;
  }

  // Add path to field causing error
  if (error.path) {
    formatted.path = error.path;
  }

  return formatted;
};

const server = new ApolloServer({
  schema,
  formatError,
});
```

---

## Part 7: Performance Monitoring

### Apollo Studio Integration

```javascript
// apollo-server.js
import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginUsageReporting } from '@apollo/server/plugin/usageReporting';

const server = new ApolloServer({
  schema,
  plugins: [
    ApolloServerPluginUsageReporting({
      // Send metrics to Apollo Studio
      rewriteError: (err, errorInfo) => {
        // Log authentication errors
        if (errorInfo.errorMessage?.includes('Unauthorized')) {
          return null;
        }
        return err;
      },
      determineGraphQLOperation: ({ document }) => {
        // Track operation details
        return {
          operationName: getOperationName(document),
        };
      },
    }),
  ],
  introspection: process.env.NODE_ENV !== 'production',
});
```

### Custom Performance Metrics

```javascript
// middleware/performance.js
const performanceMiddleware = {
  async requestDidStart({ request }) {
    const startTime = Date.now();
    
    return {
      async didResolveOperation({ operationName, document }) {
        const complexity = costAnalysis(schema, document, costs);
        metrics.graphql_query_complexity.observe(complexity);
        metrics.graphql_operation.labels(operationName).inc();
      },
      
      async willSendResponse() {
        const duration = Date.now() - startTime;
        metrics.graphql_request_duration_ms.observe(duration);
        
        if (duration > 1000) {
          logger.warn(`Slow GraphQL request: ${duration}ms`);
        }
      },
    };
  },
};
```

---

## Deployment

See [GRAPHQL_DEPLOYMENT.md](GRAPHQL_DEPLOYMENT.md) for Kubernetes manifests and setup instructions.

---

## Related Documentation

- [WEBSOCKET_SUBSCRIPTIONS.md](WEBSOCKET_SUBSCRIPTIONS.md) - Real-time updates
- [QUERY_OPTIMIZATION.md](QUERY_OPTIMIZATION.md) - Advanced optimization
- [GRAPHQL_DEPLOYMENT.md](GRAPHQL_DEPLOYMENT.md) - Production deployment
