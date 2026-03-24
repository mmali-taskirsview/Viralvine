# Example Applications & SDK Usage

## Overview

Production-ready example applications demonstrating ViralVine SDK usage across web, mobile, and CLI platforms.

---

## Part 1: Web Application Example

### Next.js Campaign Dashboard

Complete Next.js application showing real-time campaign metrics dashboard.

```typescript
// app/dashboard/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { useCampaignMetrics } from '@/hooks/useRealTime';
import { useGetCampaignQuery } from '@/generated/hooks';
import { Suspense } from 'react';

export default function DashboardPage({ searchParams }: any) {
  const campaignId = searchParams.cid || '1';
  const { data, loading } = useGetCampaignQuery({
    variables: { id: campaignId },
  });

  return (
    <div className="dashboard">
      <h1>Campaign Dashboard</h1>
      
      {/* Campaign Info */}
      {data?.campaign && (
        <CampaignHeader campaign={data.campaign} />
      )}

      {/* Live Metrics */}
      <Suspense fallback={<div>Loading metrics...</div>}>
        <LiveMetrics campaignId={campaignId} />
      </Suspense>

      {/* Posts Feed */}
      <PostsFeed campaignId={campaignId} />
    </div>
  );
}

function CampaignHeader({ campaign }: any) {
  return (
    <div className="header">
      <h2>{campaign.title}</h2>
      <p>{campaign.description}</p>
      <div className="status">
        <span className={`status-${campaign.status}`}>
          {campaign.status}
        </span>
      </div>
    </div>
  );
}

function LiveMetrics({ campaignId }: { campaignId: string }) {
  const { metrics } = useCampaignMetrics(campaignId);

  if (!metrics) {
    return <div>Connecting to live.....</div>;
  }

  const ctr = ((metrics.clicks / metrics.impressions) * 100).toFixed(2);

  return (
    <div className="metrics-grid">
      <MetricCard
        label="Impressions"
        value={metrics.impressions.toLocaleString()}
        trend={2.5}
      />
      <MetricCard
        label="Clicks"
        value={metrics.clicks.toLocaleString()}
        trend={3.2}
      />
      <MetricCard
        label="CTR"
        value={`${ctr}%`}
        trend={1.8}
      />
      <MetricCard
        label="Engagement"
        value={`${metrics.engagementRate.toFixed(2)}%`}
        trend={-0.5}
      />
    </div>
  );
}

function MetricCard({ label, value, trend }: any) {
  return (
    <div className="metric-card">
      <h3>{label}</h3>
      <p className="value">{value}</p>
      <p className={`trend ${trend > 0 ? 'positive' : 'negative'}`}>
        {trend > 0 ? '+' : ''}{trend}%
      </p>
    </div>
  );
}

function PostsFeed({ campaignId }: { campaignId: string }) {
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Fetch posts (simplified)
  useEffect(() => {
    setLoading(true);
    // Load posts from API
    setLoading(false);
  }, [campaignId]);

  return (
    <div className="posts-section">
      <h3>Campaign Posts ({posts.length})</h3>
      <div className="posts-grid">
        {posts.map(post => (
          <PostPreview key={post.id} post={post} />
        ))}
      </div>
    </div>
  );
}

function PostPreview({ post }: any) {
  const { engagement } = useCampaignMetrics(post.campaignId);

  return (
    <div className="post-preview">
      <img src={post.media?.[0]} alt={post.title} />
      <h4>{post.title}</h4>
      <p>{post.content?.substring(0, 100)}...</p>
      <div className="post-stats">
        <span>👍 {engagement?.count || post.likeCount}</span>
        <span>💬 {post.commentCount}</span>
      </div>
    </div>
  );
}
```

### Mutations Example

```typescript
// app/campaigns/create/page.tsx
'use client';

import { useState } from 'react';
import { useCreateCampaignMutation } from '@/generated/hooks';
import { useRouter } from 'next/navigation';

export default function CreateCampaignPage() {
  const router = useRouter();
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    startDate: '',
    endDate: '',
  });

  const [createCampaign, { loading }] = useCreateCampaignMutation({
    onCompleted: (data) => {
      // Navigate to new campaign
      router.push(`/campaigns/${data.createCampaign.campaign.id}`);
    },
    onError: (error) => {
      console.error('Failed to create campaign:', error);
      // Show error to user
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    await createCampaign({
      variables: {
        input: {
          title: formData.title,
          description: formData.description,
          startDate: formData.startDate,
          endDate: formData.endDate,
        },
      },
    });
  };

  return (
    <form onSubmit={handleSubmit} className="create-campaign-form">
      <input
        type="text"
        placeholder="Campaign Title"
        value={formData.title}
        onChange={(e) =>
          setFormData({ ...formData, title: e.target.value })
        }
        required
      />

      <textarea
        placeholder="Description"
        value={formData.description}
        onChange={(e) =>
          setFormData({ ...formData, description: e.target.value })
        }
      />

      <input
        type="date"
        value={formData.startDate}
        onChange={(e) =>
          setFormData({ ...formData, startDate: e.target.value })
        }
        required
      />

      <input
        type="date"
        value={formData.endDate}
        onChange={(e) =>
          setFormData({ ...formData, endDate: e.target.value })
        }
        required
      />

      <button type="submit" disabled={loading}>
        {loading ? 'Creating...' : 'Create Campaign'}
      </button>
    </form>
  );
}
```

---

## Part 2: Mobile Application Example

### iOS SwiftUI Example

```swift
// ContentView.swift
import SwiftUI

struct ContentView: View {
    @StateObject private var viewModel = FeedViewModel()
    
    var body: some View {
        NavigationView {
            VStack {
                if viewModel.isLoading {
                    ProgressView()
                } else if let error = viewModel.error {
                    VStack {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.largeTitle)
                        Text("Error loading feed")
                        Button("Retry") {
                            viewModel.loadFeed()
                        }
                        .buttonStyle(.bordered)
                    }
                } else {
                    List {
                        ForEach(viewModel.posts) { post in
                            NavigationLink(destination: PostDetailView(postId: post.id)) {
                                PostRow(post: post)
                            }
                        }
                        
                        if viewModel.hasMore {
                            Button("Load More") {
                                viewModel.loadMore()
                            }
                        }
                    }
                }
            }
            .navigationTitle("Feed")
        }
        .onAppear {
            viewModel.loadFeed()
        }
    }
}

struct PostRow: View {
    let post: Post
    
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                AsyncImage(url: URL(string: post.author.avatar)) { image in
                    image.resizable()
                } placeholder: {
                    Color.gray
                }
                .frame(width: 40, height: 40)
                .clipShape(Circle())
                
                VStack(alignment: .leading) {
                    Text(post.author.username)
                        .font(.headline)
                    Text(post.createdAt.formatted())
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
            }
            
            Text(post.title)
                .font(.headline)
            
            Text(post.content)
                .font(.body)
                .lineLimit(3)
            
            HStack(spacing: 20) {
                Label("\(post.likeCount)", systemImage: "heart")
                Label("\(post.commentCount)", systemImage: "message")
                Label("Share", systemImage: "square.and.arrow.up")
            }
            .font(.caption)
            .foregroundColor(.blue)
        }
        .padding(.vertical, 8)
    }
}

@MainActor
class FeedViewModel: ObservableObject {
    @Published var posts: [Post] = []
    @Published var isLoading = false
    @Published var error: Error?
    @Published var hasMore = false
    
    private let client = ViralVineGraphQLClient()
    private var endCursor: String?
    
    func loadFeed() {
        isLoading = true
        Task {
            do {
                let response = try await client.getPosts(first: 20)
                self.posts = response.posts
                self.endCursor = response.pageInfo.endCursor
                self.hasMore = response.pageInfo.hasNextPage
                self.isLoading = false
            } catch {
                self.error = error
                self.isLoading = false
            }
        }
    }
    
    func loadMore() {
        guard let cursor = endCursor else { return }
        
        Task {
            do {
                let response = try await client.getPosts(first: 20, after: cursor)
                self.posts.append(contentsOf: response.posts)
                self.endCursor = response.pageInfo.endCursor
                self.hasMore = response.pageInfo.hasNextPage
            } catch {
                self.error = error
            }
        }
    }
}
```

### Real-Time Updates on iOS

```swift
// PostDetailView.swift
import SwiftUI

struct PostDetailView: View {
    let postId: String
    @StateObject private var viewModel = PostDetailViewModel()
    
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let post = viewModel.post {
                    // Post content
                    Text(post.title).font(.title2)
                    Text(post.content).font(.body)
                    
                    // Real-time engagement
                    HStack(spacing: 20) {
                        EngagementItem(
                            icon: "heart.fill",
                            count: viewModel.engagement?.count ?? post.likeCount
                        )
                        EngagementItem(
                            icon: "message.fill",
                            count: post.commentCount
                        )
                    }
                    .padding()
                    .background(Color(.systemGray6))
                    .cornerRadius(8)
                    
                    // Comments
                    VStack(alignment: .leading) {
                        Text("Comments").font(.headline)
                        ForEach(post.comments) { comment in
                            CommentRow(comment: comment)
                        }
                    }
                }
            }
            .padding()
        }
        .navigationTitle("Post")
        .onAppear {
            viewModel.loadPost(id: postId)
            viewModel.subscribeToEngagement(postId: postId)
        }
    }
}

struct EngagementItem: View {
    let icon: String
    let count: Int
    
    var body: some View {
        HStack {
            Image(systemName: icon)
                .foregroundColor(.red)
            Text(String(count))
                .font(.headline)
        }
    }
}

@MainActor
class PostDetailViewModel: ObservableObject {
    @Published var post: Post?
    @Published var engagement: PostEngagement?
    @Published var isLoading = false
    
    private let client = ViralVineGraphQLClient()
    private var subscriptionCancellable: AnyCancellable?
    
    func loadPost(id: String) {
        isLoading = true
        Task {
            do {
                self.post = try await client.getPost(id: id)
                self.isLoading = false
            } catch {
                print("Error loading post: \(error)")
                self.isLoading = false
            }
        }
    }
    
    func subscribeToEngagement(postId: String) {
        Task {
            for await engagement in await client.subscribeToEngagement(postId: postId) {
                self.engagement = engagement
            }
        }
    }
}
```

---

## Part 3: CLI Application Example

### Command-Line Tool

```typescript
// cli/index.ts
#!/usr/bin/env node

import * as fs from 'fs';
import * as path from 'path';
import { Command } from 'commander';
import Table from 'cli-table3';
import chalk from 'chalk';
import { apolloClient } from '../api/apollo-client';
import { gql } from '@apollo/client';

const program = new Command();

// List users
program
  .command('users')
  .description('List users from ViralVine')
  .option('-l, --limit <number>', 'Limit results', '10')
  .action(async (options) => {
    try {
      const result = await apolloClient.query({
        query: gql`
          query ListUsers($first: Int!) {
            users(first: $first) {
              edges {
                node {
                  id
                  username
                  email
                  followerCount
                }
              }
            }
          }
        `,
        variables: { first: parseInt(options.limit) },
      });

      const users = result.data.users.edges.map((e: any) => e.node);

      const table = new Table({
        head: ['ID', 'Username', 'Email', 'Followers'],
      });

      users.forEach((user: any) => {
        table.push([user.id, user.username, user.email, user.followerCount]);
      });

      console.log(table.toString());
    } catch (error) {
      console.error(chalk.red('Error:', error));
    }
  });

// Get user details
program
  .command('user <userId>')
  .description('Get user details')
  .action(async (userId) => {
    try {
      const result = await apolloClient.query({
        query: gql`
          query GetUser($id: ID!) {
            user(id: $id) {
              id
              username
              email
              bio
              avatar
              followerCount
              followingCount
              posts {
                edges {
                  node {
                    id
                    title
                    likeCount
                  }
                }
              }
            }
          }
        `,
        variables: { id: userId },
      });

      const user = result.data.user;

      console.log(chalk.bold('\nUser Details:'));
      console.log(`ID: ${user.id}`);
      console.log(`Username: ${user.username}`);
      console.log(`Email: ${user.email}`);
      console.log(`Bio: ${user.bio}`);
      console.log(`Followers: ${user.followerCount}`);
      console.log(`Following: ${user.followingCount}`);
      console.log(`Posts: ${user.posts.edges.length}\n`);
    } catch (error) {
      console.error(chalk.red('Error:', error));
    }
  });

// Create post (requires auth)
program
  .command('post:create')
  .description('Create a new post')
  .option('-t, --title <title>', 'Post title')
  .option('-c, --content <content>', 'Post content')
  .option('-c, --campaign-id <id>', 'Campaign ID')
  .action(async (options) => {
    if (!options.title || !options.content || !options.campaignId) {
      console.error(chalk.red('Missing required options'));
      return;
    }

    try {
      const result = await apolloClient.mutate({
        mutation: gql`
          mutation CreatePost($input: CreatePostInput!) {
            createPost(input: $input) {
              post {
                id
                title
              }
            }
          }
        `,
        variables: {
          input: {
            title: options.title,
            content: options.content,
            campaignId: options.campaignId,
          },
        },
      });

      console.log(chalk.green(`✓ Post created: ${result.data.createPost.post.id}`));
    } catch (error) {
      console.error(chalk.red('Error:', error));
    }
  });

// Search posts
program
  .command('search <query>')
  .description('Search posts')
  .action(async (query) => {
    try {
      const result = await apolloClient.query({
        query: gql`
          query SearchPosts($query: String!, $first: Int!) {
            searchPosts(query: $query, first: $first) {
              edges {
                node {
                  id
                  title
                  likeCount
                }
              }
              totalCount
            }
          }
        `,
        variables: { query, first: 10 },
      });

      const { edges, totalCount } = result.data.searchPosts;

      console.log(chalk.bold(`\nSearching for: "${query}"`));
      console.log(chalk.dim(`Found ${totalCount} results\n`));

      edges.forEach((edge: any) => {
        console.log(`• ${edge.node.title}`);
        console.log(`  ID: ${edge.node.id} | Likes: ${edge.node.likeCount}`);
      });
    } catch (error) {
      console.error(chalk.red('Error:', error));
    }
  });

// Export schema
program
  .command('schema:export')
  .description('Export GraphQL schema')
  .option('-o, --output <path>', 'Output file', 'schema.graphql')
  .action(async (options) => {
    try {
      const introspection = await apolloClient.query({
        query: gql`
          query IntrospectionQuery {
            __schema {
              queryType { name }
              mutationType { name }
              subscriptionType { name }
              types {
                name
                description
                fields {
                  name
                  description
                }
              }
            }
          }
        `,
      });

      fs.writeFileSync(
        options.output,
        JSON.stringify(introspection.data.__schema, null, 2)
      );

      console.log(chalk.green(`✓ Schema exported to ${options.output}`));
    } catch (error) {
      console.error(chalk.red('Error:', error));
    }
  });

program.parse(process.argv);
```

### Usage

```bash
# Make CLI executable
chmod +x cli/index.ts

# List users
npx viralvine-cli users --limit 20

# Get user details
npx viralvine-cli user user-123

# Search posts
npx viralvine-cli search "marketing tips"

# Create post (if authenticated)
npx viralvine-cli post:create \
  --title "My Campaign" \
  --content "Check this out!" \
  --campaign-id 1

# Export schema
npx viralvine-cli schema:export --output schema.graphql
```

---

## Part 4: API Data Fetching Example

### Server-Side Data Fetching (Next.js)

```typescript
// app/campaigns/page.tsx
import { apolloClient } from '@/api/apollo-client';
import { GetCampaignsDocument } from '@/generated';

export const revalidate = 60; // ISR: revalidate every 60 seconds

async function fetchCampaigns() {
  try {
    const { data } = await apolloClient.query({
      query: GetCampaignsDocument,
      variables: { first: 50 },
    });
    return data.campaigns;
  } catch (error) {
    console.error('Failed to fetch campaigns:', error);
    return null;
  }
}

export default async function CampaignsPage() {
  const campaigns = await fetchCampaigns();

  if (!campaigns) {
    return <div>Failed to load campaigns</div>;
  }

  return (
    <div>
      <h1>Campaigns</h1>
      <div className="campaigns-grid">
        {campaigns.edges.map((edge: any) => (
          <CampaignCard key={edge.node.id} campaign={edge.node} />
        ))}
      </div>
    </div>
  );
}

function CampaignCard({ campaign }: any) {
  return (
    <div className="campaign-card">
      <h3>{campaign.title}</h3>
      <p>{campaign.description}</p>
      <a href={`/campaigns/${campaign.id}`}>View Details</a>
    </div>
  );
}
```

---

## Part 5: Error Handling Examples

### Global Error Boundary

```typescript
// app/error.tsx
'use client';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="error-page">
      <h2>Something went wrong!</h2>
      <p>{error.message}</p>
      <button onClick={() => reset()}>Try again</button>
    </div>
  );
}
```

### GraphQL Error Handling

```typescript
// hooks/useQueryWithErrorHandling.ts
import { useQuery, ApolloError } from '@apollo/client';

export function useQueryWithErrorHandling(query: any, variables: any) {
  const { data, loading, error } = useQuery(query, { variables });

  const handleError = (error: ApolloError) => {
    if (error.graphQLErrors.length) {
      error.graphQLErrors.forEach(err => {
        console.error(`GraphQL Error: ${err.message}`);
      });
    }
    if (error.networkError) {
      console.error('Network error:', error.networkError);
    }
  };

  if (error) handleError(error);

  return { data, loading, error };
}
```

---

Related: [CLIENT_SDK_GENERATION.md](CLIENT_SDK_GENERATION.md), [APOLLO_CLIENT_SDK.md](APOLLO_CLIENT_SDK.md), [MOBILE_SDK_SETUP.md](MOBILE_SDK_SETUP.md)
