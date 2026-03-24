# GraphQL Client SDK Generation

## Overview

Auto-generate type-safe, production-ready SDKs for all client platforms from the ViralVine GraphQL schema:

- **TypeScript Web Client** (React, Next.js)
- **React Native Mobile** (Expo, iOS/Android)
- **Kotlin Android SDK** (native)
- **Swift iOS SDK** (native)
- **Python Backend Client** (for microservices)
- **CLI Tools** (command-line usage)

All SDKs fully typed, fully documented, with zero manual maintenance.

---

## Part 1: Setup & Configuration

### Installation

```bash
# NPM packages
npm install -D @graphql-codegen/cli @graphql-codegen/typescript @graphql-codegen/typescript-operations @graphql-codegen/typescript-react-apollo @graphql-codegen/add @graphql-codegen/typed-document-node

# For mobile SDKs
npm install -D @graphql-codegen/kotlin @graphql-codegen/swift

# For documentation
npm install -D @graphql-codegen/introspection

# Plugin: generate resolver types (backend)
npm install -D @graphql-codegen/typescript-resolvers
```

### Configuration File

```yaml
# codegen.ts
import type { CodegenConfig } from '@graphql-codegen/cli';

const config: CodegenConfig = {
  overwrite: true,
  
  # Download schema from production Apollo Server
  schema: {
    'https://api.viralvine.io/graphql': {
      headers: {
        Authorization: 'Bearer ${APOLLO_SCHEMA_TOKEN}',
      },
    },
  },
  
  # Define all documents (queries, mutations, subscriptions)
  documents: ['src/**/*.graphql', 'src/**/*.ts', 'src/**/*.tsx'],
  
  generates: {
    # 1. TypeScript types from schema
    './src/generated/graphql.ts': {
      plugins: ['typescript'],
      config: {
        constAssertion: true,
        maybeValue: 'T | null',
        immutableTypes: true,
        enumsAsTypes: true,
      },
    },
    
    # 2. Operation types (queries/mutations/subscriptions)
    './src/generated/': {
      preset: 'client',
      presetConfig: {
        fragmentMasking: false,  # Flat types for easier use
      },
      plugins: [
        'typescript-operations',
      ],
    },
    
    # 3. React Apollo hooks
    './src/generated/hooks.ts': {
      plugins: ['typescript-react-apollo'],
      config: {
        withHooks: true,
        withComponent: false,
        withHOC: false,
      },
    },
    
    # 4. Typed DocumentNode (for Apollo Client)
    './src/generated/documents.ts': {
      plugins: ['typed-document-node'],
    },
    
    # 5. Schema documentation (markdown)
    './docs/schema.md': {
      plugins: ['schema-ast'],
      config: {
        includeDescriptions: true,
      },
    },
    
    # 6. For mobile: Kotlin SDK
    './android/app/src/main/kotlin/com/viralvine/api/generated/': {
      plugins: ['kotlin'],
      config: {
        packageName: 'com.viralvine.api.generated',
      },
    },
    
    # 7. For iOS: Swift SDK
    './ios/ViralVine/Generated/API.swift': {
      plugins: ['swift'],
      config: {
        packageName: 'ViralVine',
      },
    },
  },
  
  # Watch for schema changes
  watch: true,
  watchPattern: ['src/**/*.graphql'],
  
  # Ignore operations in test files
  ignoreNoDocuments: false,
};

export default config;
```

---

## Part 2: Writing GraphQL Operations

### Query Documents

```graphql
# src/graphql/queries.graphql

query GetUser($id: ID!) {
  user(id: $id) {
    id
    username
    email
    avatar
    bio
    followerCount
    followingCount
    engagement {
      likes
      comments
      shares
    }
  }
}

query ListUsers($first: Int!, $after: String) {
  users(first: $first, after: $after) {
    edges {
      node {
        id
        username
        avatar
      }
      cursor
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}

query GetCampaignWithMetrics($id: ID!) {
  campaign(id: $id) {
    id
    title
    description
    status
    startDate
    endDate
    metrics {
      impressions
      clicks
      engagementRate
    }
    posts {
      edges {
        node {
          id
          title
          likeCount
          commentCount
        }
      }
    }
  }
}

query SearchPosts($query: String!, $first: Int!) {
  searchPosts(query: $query, first: $first) {
    edges {
      node {
        id
        title
        content
        author {
          username
        }
        createdAt
      }
    }
    totalCount
  }
}
```

### Mutation Documents

```graphql
# src/graphql/mutations.graphql

mutation CreatePost($input: CreatePostInput!) {
  createPost(input: $input) {
    post {
      id
      title
      content
      author {
        id
        username
      }
      createdAt
    }
    errors {
      field
      message
    }
  }
}

mutation UpdateUserProfile($input: UpdateUserInput!) {
  updateUser(input: $input) {
    user {
      id
      username
      email
      bio
      avatar
    }
    errors {
      field
      message
    }
  }
}

mutation LikePost($postId: ID!) {
  likePost(postId: $postId) {
    like {
      id
      user {
        id
      }
      post {
        id
        likeCount
      }
    }
    error {
      code
      message
    }
  }
}

mutation FollowUser($userId: ID!) {
  followUser(userId: $userId) {
    user {
      id
      followingCount
    }
  }
}
```

### Subscription Documents

```graphql
# src/graphql/subscriptions.graphql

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

subscription OnNotification {
  notificationReceived {
    id
    type
    actor {
      id
      username
    }
    read
    createdAt
  }
}

subscription OnCampaignMetricsUpdated($campaignId: ID!) {
  campaignMetricsUpdated(campaignId: $campaignId) {
    campaignId
    impressions
    clicks
    engagementRate
    timestamp
  }
}
```

---

## Part 3: Generation Process

### Generate SDKs

```bash
# TypeScript (web client)
npm run generate:client

# Kotlin (Android)
npm run generate:android

# Swift (iOS)
npm run generate:ios

# Python (backend)
npm run generate:python

# All at once
npm run generate
```

### Package.json Scripts

```json
{
  "scripts": {
    "generate": "graphql-codegen",
    "generate:client": "graphql-codegen --config codegen.ts --only typescript-react-apollo",
    "generate:android": "graphql-codegen --config codegen.ts --only kotlin",
    "generate:ios": "graphql-codegen --config codegen.ts --only swift",
    "generate:python": "graphql-codegen --config codegen.ts --only python",
    "generate:watch": "graphql-codegen --config codegen.ts --watch",
    "generate:uat": "APOLLO_SCHEMA_TOKEN=uat-token npm run generate",
    "generate:prod": "APOLLO_SCHEMA_TOKEN=prod-token npm run generate"
  }
}
```

### Generated TypeScript Output

After running `npm run generate`, you'll get:

```typescript
// src/generated/graphql.ts (auto-generated)
export type Query = {
  readonly __typename?: 'Query';
  readonly user?: Maybe<User>;
  readonly users: UserConnection;
  readonly campaign?: Maybe<Campaign>;
  readonly searchPosts: PostConnection;
};

export type User = {
  readonly __typename?: 'User';
  readonly id: Scalars['ID'];
  readonly username: Scalars['String'];
  readonly email: Scalars['String'];
  readonly avatar?: Maybe<Scalars['String']>;
  readonly bio?: Maybe<Scalars['String']>;
  readonly followerCount: Scalars['Int'];
  readonly followingCount: Scalars['Int'];
  readonly engagement?: Maybe<UserEngagement>;
};

export type Campaign = {
  readonly __typename?: 'Campaign';
  readonly id: Scalars['ID'];
  readonly title: Scalars['String'];
  readonly status: CampaignStatus;
  readonly metrics?: Maybe<CampaignMetrics>;
  readonly posts: PostConnection;
};

// src/generated/hooks.ts (auto-generated hooks)
export const useGetUserQuery = (
  baseOptions?: Apollo.QueryHookOptions<GetUserQuery, GetUserQueryVariables>
) => {
  const options = {...defaultOptions, ...baseOptions};
  return Apollo.useQuery<GetUserQuery, GetUserQueryVariables>(
    GetUserDocument,
    options
  );
};

export const useCreatePostMutation = (
  baseOptions?: Apollo.MutationHookOptions<CreatePostMutation, CreatePostMutationVariables>
) => {
  const options = {...defaultOptions, ...baseOptions};
  return Apollo.useMutation<CreatePostMutation, CreatePostMutationVariables>(
    CreatePostDocument,
    options
  );
};

export const useOnPostEngagedSubscription = (
  baseOptions?: Apollo.SubscriptionHookOptions<OnPostEngagedSubscription, OnPostEngagedSubscriptionVariables>
) => {
  const options = {...defaultOptions, ...baseOptions};
  return Apollo.useSubscription<OnPostEngagedSubscription, OnPostEngagedSubscriptionVariables>(
    OnPostEngagedSubscriptionDocument,
    options
  );
};
```

---

## Part 4: TypeScript SDK Structure

### Generated Project Layout

```
web/src/
├── generated/
│   ├── graphql.ts              # All types
│   ├── graphql.schema.json     # Full schema
│   └── hooks.ts                # React hooks
├── gql/
│   ├── queries.graphql         # Query operations
│   ├── mutations.graphql       # Mutation operations
│   └── subscriptions.graphql   # Subscription operations
├── api/
│   ├── client.ts               # Apollo Client config
│   └── index.ts                # API exports
├── pages/
│   ├── user/[id].tsx           # Using useGetUserQuery hook
│   ├── campaigns.tsx           # Using Apollo hooks
│   └── inbox.tsx               # Real-time with subscriptions
└── components/
    ├── UserCard.tsx            # Typed components
    ├── CampaignList.tsx
    └── RealTimeMetrics.tsx
```

---

## Part 5: Kotlin Android SDK

### Generated Kotlin Code

After generation, Kotlin SDK includes:

```kotlin
// Generated from schema
sealed class Query : GraphQLQuery() {
    data class GetUser(val id: ID) : Query() {
        override val query = """
            query GetUser(${'$'}id: ID!) {
              user(id: ${'$'}id) {
                id
                username
                email
                avatar
              }
            }
        """.trimIndent()
    }
}

data class User(
    val id: ID,
    val username: String,
    val email: String,
    val avatar: String? = null,
    val bio: String? = null,
    val followerCount: Int,
    val followingCount: Int
)

// Apollo client wrapper
class ViralVineGraphQLClient(val httpClient: OkHttpClient) {
    private val apolloClient = ApolloClient.builder()
        .serverUrl("https://api.viralvine.io/graphql")
        .httpClient(httpClient)
        .build()
    
    suspend fun getUser(id: String): ApolloResponse<User> {
        return apolloClient.query(Query.GetUser(id)).execute()
    }
    
    suspend fun createPost(input: CreatePostInput): ApolloResponse<Post> {
        return apolloClient.mutation(Mutation.CreatePost(input)).execute()
    }
    
    fun subscribeToNotifications(): Flow<Notification> = flow {
        val subscription = Subscription.OnNotification()
        apolloClient.subscription(subscription)
            .toFlow()
            .collect { response ->
                emit(response.data?.notification)
            }
    }
}
```

### Android Integration

```kotlin
// In your Android Activity
class HomePage : Fragment() {
    private val viewModel: HomeViewModel by viewModels()
    private val graphQLClient = ViralVineGraphQLClient(
        OkHttpClient.Builder().build()
    )
    
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        
        // Fetch user
        viewModel.loadUser(userId) {
            graphQLClient.getUser(userId)
        }
        
        // Listen to notifications (real-time)
        lifecycleScope.launch {
            graphQLClient.subscribeToNotifications()
                .collect { notification ->
                    updateNotificationUI(notification)
                }
        }
    }
}
```

---

## Part 6: Swift iOS SDK

### Generated Swift Code

```swift
// Generated from schema
public struct User: Codable {
    public let id: ID
    public let username: String
    public let email: String
    public let avatar: String?
    public let bio: String?
    public let followerCount: Int
    public let followingCount: Int
}

public struct Campaign: Codable {
    public let id: ID
    public let title: String
    public let status: CampaignStatus
    public let metrics: CampaignMetrics?
    public let posts: PostConnection
}

// Apollo client wrapper
public class ViralVineGraphQLClient {
    private let apollo: ApolloClient
    
    public init() {
        let configuration = URLSessionConfiguration.default
        let store = ApolloStore()
        
        self.apollo = ApolloClient(
            url: URL(string: "https://api.viralvine.io/graphql")!,
            configuration: configuration,
            store: store
        )
    }
    
    public func getUser(id: String) async throws -> User {
        let query = GetUserQuery(id: id)
        let result = try await apollo.fetch(query: query)
        return result.data?.user ?? throw APIError.notFound
    }
    
    public func createPost(input: CreatePostInput) async throws -> Post {
        let mutation = CreatePostMutation(input: input)
        let result = try await apollo.perform(mutation: mutation)
        return result.data?.createPost.post ?? throw APIError.failed
    }
    
    public func subscribeToNotifications() -> AsyncStream<Notification> {
        AsyncStream { continuation in
            let subscription = OnNotificationSubscription()
            
            let cancellable = apollo.subscribe(
                subscription: subscription
            ) { result in
                switch result {
                case .success(let data, _):
                    if let notification = data.notificationReceived {
                        continuation.yield(notification)
                    }
                case .failure(let error):
                    continuation.finish(throwing: error)
                }
            }
        }
    }
}
```

### SwiftUI Integration

```swift
import SwiftUI

struct UserView: View {
    @StateObject private var viewModel = UserViewModel()
    let userId: String
    
    var body: some View {
        if let user = viewModel.user {
            VStack(alignment: .leading, spacing: 16) {
                if let avatar = user.avatar {
                    AsyncImage(url: URL(string: avatar))
                        .frame(height: 200)
                }
                
                Text(user.username)
                    .font(.title)
                
                Text(user.bio ?? "")
                    .foregroundColor(.secondary)
                
                HStack(spacing: 20) {
                    Label("\(user.followerCount)", systemImage: "person.fill")
                    Label("\(user.followingCount)", systemImage: "person.badge.plus")
                }
            }
        } else {
            ProgressView()
        }
    }
    
    override func onAppear() {
        viewModel.loadUser(id: userId)
    }
}

class UserViewModel: ObservableObject {
    @Published var user: User?
    private let client = ViralVineGraphQLClient()
    
    func loadUser(id: String) {
        Task {
            do {
                self.user = try await client.getUser(id: id)
            } catch {
                print("Error loading user: \(error)")
            }
        }
    }
}
```

---

## Part 7: Python Backend Client

### Generated Python SDK

```python
# Generated from schema
from typing import Optional, List
from dataclasses import dataclass

@dataclass
class User:
    id: str
    username: str
    email: str
    avatar: Optional[str] = None
    bio: Optional[str] = None
    follower_count: int = 0
    following_count: int = 0

@dataclass
class Campaign:
    id: str
    title: str
    status: str
    metrics: Optional['CampaignMetrics'] = None
    posts: Optional['PostConnection'] = None

# Client wrapper
import aiohttp
from gql import gql, Client
from gql.transport.aiohttp import AIOHTTPTransport

class ViralVineGraphQLClient:
    def __init__(self, url: str = "https://api.viralvine.io/graphql"):
        self.url = url
        self.client = None
    
    async def __aenter__(self):
        transport = AIOHTTPTransport(url=self.url)
        self.client = Client(transport=transport, fetch_schema_from_transport=True)
        return self
    
    async def __aexit__(self, *args):
        await self.client.close_async()
    
    async def get_user(self, user_id: str) -> User:
        query = gql("""
            query GetUser($id: ID!) {
              user(id: $id) {
                id
                username
                email
                avatar
                bio
                followerCount
                followingCount
              }
            }
        """)
        result = await self.client.execute(
            query,
            variable_values={"id": user_id}
        )
        return User(**result["user"])
    
    async def create_post(self, title: str, content: str) -> 'Post':
        mutation = gql("""
            mutation CreatePost($input: CreatePostInput!) {
              createPost(input: $input) {
                post {
                  id
                  title
                  content
                }
              }
            }
        """)
        result = await self.client.execute(
            mutation,
            variable_values={"input": {"title": title, "content": content}}
        )
        return result["createPost"]["post"]

# Usage
async def main():
    async with ViralVineGraphQLClient() as client:
        user = await client.get_user("user-123")
        print(f"User: {user.username}")
```

---

## Part 8: CLI Code Generation

### Pre-built CLI Scripts

After generation, developers can use CLI commands:

```bash
# Initialize SDK in new project
viralvine-sdk init --platform web
viralvine-sdk init --platform mobile
viralvine-sdk init --platform backend

# Generate types from schema
viralvine-sdk generate --schema https://api.viralvine.io/graphql

# Generate specific docs
viralvine-sdk docs --format markdown
viralvine-sdk docs --format html

# Validate operations against schema
viralvine-sdk validate --operations ./src/gql/*.graphql

# Type-check operations
viralvine-sdk typecheck

# Export schema
viralvine-sdk export-schema --format sdl
viralvine-sdk export-schema --format introspection
```

### Generated CLI Help

```bash
$ viralvine-sdk --help

Usage: viralvine-sdk [command] [options]

Commands:
  init <platform>          Initialize SDK for platform (web|mobile|backend)
  generate                 Generate types from schema
  docs [format]            Generate documentation
  validate [path]          Validate GraphQL operations
  typecheck                Type-check operations against schema
  export-schema [format]   Export GraphQL schema
  
Options:
  --schema <url>           GraphQL schema URL
  --output <path>          Output directory
  --watch                  Watch for changes and regenerate
  --config <file>          Config file path
  --help                   Show this help message
```

---

## Part 9: Generation CI/CD Pipeline

### GitHub Actions Workflow

```yaml
# .github/workflows/generate-sdk.yml
name: Generate Client SDKs

on:
  push:
    paths:
      - 'api/schema/**'
      - 'codegen.ts'
  workflow_dispatch:

jobs:
  generate:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v3
    
    - uses: actions/setup-node@v3
      with:
        node-version: 18
        cache: npm
    
    - run: npm ci
    
    # Generate all SDKs
    - run: npm run generate
      env:
        APOLLO_SCHEMA_TOKEN: ${{ secrets.APOLLO_SCHEMA_TOKEN }}
    
    # TypeScript validation
    - run: npx tsc --noEmit
    
    # Publish to NPM (TypeScript SDK)
    - uses: changesets/action@v1
      if: github.ref == 'refs/heads/main'
      with:
        publish: npm run publish:sdk
      env:
        NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
    
    # Publish to Maven (Kotlin)
    - run: npm run publish:android
      if: github.ref == 'refs/heads/main'
      env:
        MAVEN_USERNAME: ${{ secrets.MAVEN_USERNAME }}
        MAVEN_PASSWORD: ${{ secrets.MAVEN_PASSWORD }}
    
    # Publish to CocoaPods (Swift)
    - run: npm run publish:ios
      if: github.ref == 'refs/heads/main'
      env:
        COCOAPODS_TOKEN: ${{ secrets.COCOAPODS_TOKEN }}
    
    # Create PR with generated files
    - uses: peter-evans/create-pull-request@v4
      with:
        commit-message: 'chore: regenerate SDKs'
        title: 'chore: regenerate client SDKs'
        body: 'Generated SDKs from latest GraphQL schema'
```

---

## Part 10: Documentation Generation

### Generated Schema Documentation

After running generation, you get comprehensive docs:

```markdown
# ViralVine GraphQL Schema (auto-generated)

## Queries

### user(id: ID!): User
Fetch a single user by ID.

**Parameters:**
- `id` (ID!): User ID

**Returns:** User
- `id` (ID!): User identifier
- `username` (String!): Username
- `email` (String!): Email address
- `avatar` (String): Avatar URL
- `bio` (String): User bio

**Example:**
\`\`\`graphql
query GetUser {
  user(id: "user-123") {
    id
    username
    email
  }
}
\`\`\`

### users(first: Int!, after: String): UserConnection
List all users with pagination.

### campaign(id: ID!): Campaign
Fetch campaign details.

### searchPosts(query: String!, first: Int!): PostConnection
Full-text search posts.

## Mutations

### createPost(input: CreatePostInput!): CreatePostPayload
Create a new post.

**Parameters:**
- `input` (CreatePostInput!):
  - `campaignId` (ID!): Campaign ID
  - `title` (String!): Post title
  - `content` (String!): Post content
  - `media` ([Upload!]): Attached media files

**Returns:** CreatePostPayload
- `post` (Post!): Created post
- `errors` ([FieldError!]): Field-level errors

## Subscriptions

### postEngaged(postId: ID!): PostEngagement!
Real-time engagement updates on a post.

### notificationReceived: Notification!
Real-time notifications for current user.

### onCampaignMetricsUpdated(campaignId: ID!): CampaignMetrics!
Real-time metrics updates.

## Types

### User
User account type.

### Campaign
Marketing campaign.

### Post
Social media post.

[... full schema documentation ...]
```

---

## Publishing Generated SDKs

### NPM (TypeScript)

```bash
npm publish --access public
```

Package published to: `https://npmjs.com/package/@viralvine/graphql-sdk`

```typescript
// Usage in projects
import { useGetUserQuery, useCreatePostMutation } from '@viralvine/graphql-sdk';
```

### Maven (Kotlin)

```bash
# Published to Maven Central
maven publish
```

Gradle dependency:
```gradle
dependencies {
    implementation 'com.viralvine:graphql-sdk:1.0.0'
}
```

### CocoaPods (Swift)

```bash
pod repo push CocoaPods ViralVineGraphQLSDK.podspec
```

Pod specification:
```ruby
Pod::Spec.new do |s|
  s.name = 'ViralVineGraphQLSDK'
  s.version = '1.0.0'
  s.source = { git: 'https://github.com/viralvine/sdk-swift.git' }
end
```

Usage in Xcode:
```swift
import ViralVineGraphQLSDK
```

---

## Part 11: SDK Versioning & Compatibility

### Semantic Versioning

**SDK Version** = **Schema Version**

When GraphQL schema changes:
- **MAJOR** (1.0.0 → 2.0.0): Breaking changes (field removed, type changed)
- **MINOR** (1.0.0 → 1.1.0): Additive changes (new field, new type)
- **PATCH** (1.0.0 → 1.0.1): Bug fixes, documentation

### Changelog Generation

```bash
# Auto-generated changelog
## [1.1.0] - 2024-03-18

### Added
- New `User.engagement` field
- New `PostEngagement` subscription
- `@deprecated` directives documented

### Changed
- `CampaignStatus` enum values reordered

### Fixed
- Query type documentation

[Full changelog at https://github.com/viralvine/sdk/releases]
```

---

## Part 12: SDK Maintenance

### Update Process

```bash
# 1. Schema changes in GraphQL API
# 2. Run CI/CD to regenerate SDKs
# 3. Automated PR created
# 4. Team reviews changes
# 5. PR merged → SDKs published
# 6. Developers update dependencies

npm update @viralvine/graphql-sdk
pod update ViralVineGraphQLSDK
gradle dependencies --update
```

### Breaking Change Warnings

When schema has breaking changes:

```
⚠️  BREAKING CHANGE in @viralvine/graphql-sdk@2.0.0

Field `User.email` removed. Use `User.emailAddress` instead.

Migration guide: https://docs.viralvine.io/sdk/2.0-migration
```

---

Related: [APOLLO_CLIENT_SDK.md](APOLLO_CLIENT_SDK.md), [MOBILE_SDK_SETUP.md](MOBILE_SDK_SETUP.md)
