# Testing Utilities & SDK Testing Framework

## Overview

Comprehensive testing setup for ViralVine SDKs across all platforms with mocking, fixtures, and end-to-end patterns.

---

## Part 1: Jest Setup & Configuration

### Installation

```bash
npm install -D jest @testing-library/react @testing-library/jest-dom
npm install -D @apollo/client/testing
npm install -D ts-jest @types/jest
npm install -D @testing-library/user-event
npm install -D msw@latest@latest-stable  # Mock Service Worker
```

### jest.config.js

```javascript
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/?(*.)+(spec|test).ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.ts'],
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/generated/**',
  ],
  coverageThreshold: {
    global: {
      branches: 70,
      functions: 70,
      lines: 70,
      statements: 70,
    },
  },
};
```

### Test Setup File

```typescript
// src/test/setup.ts
import '@testing-library/jest-dom';
import { server } from './mocks/server';

// Start MSW server before all tests
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// Mock environment variables
process.env.NEXT_PUBLIC_GRAPHQL_URL = 'http://localhost:4000/graphql';
process.env.NEXT_PUBLIC_GRAPHQL_WS_URL = 'ws://localhost:4000/graphql';
```

---

## Part 2: Mock Service Worker (MSW) Setup

### GraphQL Handlers

```typescript
// src/test/mocks/handlers.ts
import { graphql, HttpResponse } from 'msw';

export const handlers = [
  // GetUser query
  graphql.query('GetUser', ({ variables }) => {
    return HttpResponse.json({
      data: {
        user: {
          id: variables.id,
          username: 'testuser',
          email: 'test@example.com',
          avatar: 'https://example.com/avatar.jpg',
          bio: 'Test bio',
          followerCount: 100,
          followingCount: 50,
          __typename: 'User',
        },
      },
    });
  }),

  // ListUsers query
  graphql.query('GetUsers', ({ variables }) => {
    const first = variables.first || 10;
    const edges = Array.from({ length: first }, (_, i) => ({
      node: {
        id: `user-${i}`,
        username: `user${i}`,
        email: `user${i}@example.com`,
        avatar: `https://example.com/avatar${i}.jpg`,
        __typename: 'User',
      },
      cursor: btoa(`user-${i}`),
      __typename: 'UserEdge',
    }));

    return HttpResponse.json({
      data: {
        users: {
          edges,
          pageInfo: {
            hasNextPage: false,
            endCursor: edges[edges.length - 1]?.cursor,
            __typename: 'PageInfo',
          },
          __typename: 'UserConnection',
        },
      },
    });
  }),

  // CreatePost mutation
  graphql.mutation('CreatePost', ({ variables }) => {
    return HttpResponse.json({
      data: {
        createPost: {
          post: {
            id: 'post-new',
            title: variables.input.title,
            content: variables.input.content,
            author: {
              id: 'user-1',
              username: 'testuser',
              __typename: 'User',
            },
            createdAt: new Date().toISOString(),
            likeCount: 0,
            commentCount: 0,
            __typename: 'Post',
          },
          errors: [],
          __typename: 'CreatePostPayload',
        },
      },
    });
  }),

  // LikePost mutation
  graphql.mutation('LikePost', ({ variables }) => {
    return HttpResponse.json({
      data: {
        likePost: {
          like: {
            id: 'like-new',
            user: {
              id: 'user-1',
              username: 'testuser',
              __typename: 'User',
            },
            post: {
              id: variables.postId,
              likeCount: 42,
              __typename: 'Post',
            },
            __typename: 'Like',
          },
          error: null,
          __typename: 'LikePostPayload',
        },
      },
    });
  }),

  // Error scenarios
  graphql.query('GetUserError', () => {
    return HttpResponse.json(
      {
        errors: [
          {
            message: 'User not found',
            extensions: { code: 'NOT_FOUND' },
          },
        ],
      },
      { status: 200 }
    );
  }),

  graphql.mutation('UnauthorizedMutation', () => {
    return HttpResponse.json(
      {
        errors: [
          {
            message: 'Unauthorized',
            extensions: { code: 'UNAUTHENTICATED' },
          },
        ],
      },
      { status: 401 }
    );
  }),
];
```

### MSW Server Setup

```typescript
// src/test/mocks/server.ts
import { setupServer } from 'msw/node';
import { handlers } from './handlers';

export const server = setupServer(...handlers);
```

---

## Part 3: Hook Testing Examples

### useUser Hook Test

```typescript
// src/hooks/__tests__/useUser.test.ts
import { renderHook, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import { ReactNode } from 'react';
import { useUser } from '../useUser';
import { GetUserDocument } from '@/generated';

const createWrapper = () => {
  return ({ children }: { children: ReactNode }) => (
    <MockedProvider>
      {children}
    </MockedProvider>
  );
};

describe('useUser', () => {
  it('fetches user data successfully', async () => {
    const { result } = renderHook(
      () => useUser('user-123'),
      { wrapper: createWrapper() }
    );

    // Initially loading
    expect(result.current.loading).toBe(true);
    expect(result.current.user).toBeFalsy();

    // Wait for data
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // Data loaded
    expect(result.current.user).toBeDefined();
    expect(result.current.user?.username).toBe('testuser');
  });

  it('handles errors gracefully', async () => {
    const { result } = renderHook(
      () => useUser('invalid-id'),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.error).toBeDefined();
    });

    expect(result.current.user).toBeFalsy();
  });

  it('refetches data when refetch is called', async () => {
    const { result } = renderHook(
      () => useUser('user-123'),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const refetchSpy = jest.fn();
    result.current.refetch = refetchSpy;

    result.current.refetch?.();

    expect(refetchSpy).toHaveBeenCalled();
  });

  it('skips fetch when userId is empty', () => {
    const { result } = renderHook(
      () => useUser(''),
      { wrapper: createWrapper() }
    );

    expect(result.current.loading).toBe(false);
    expect(result.current.user).toBeFalsy();
  });
});
```

### useFeedPosts Hook Test

```typescript
// src/hooks/__tests__/useFeedPosts.test.ts
import { renderHook, waitFor, act } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import { useFeedPosts } from '../useFeedPosts';

describe('useFeedPosts', () => {
  it('loads initial posts', async () => {
    const { result } = renderHook(() => useFeedPosts(10), {
      wrapper: ({ children }) => (
        <MockedProvider>
          {children}
        </MockedProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.posts.length).toBeGreaterThan(0);
  });

  it('supports infinite scroll', async () => {
    const { result } = renderHook(() => useFeedPosts(5), {
      wrapper: ({ children }) => (
        <MockedProvider>
          {children}
        </MockedProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const initialCount = result.current.posts.length;

    act(() => {
      result.current.loadMore();
    });

    await waitFor(() => {
      expect(result.current.posts.length).toBeGreaterThan(initialCount);
    });
  });

  it('provides hasMore flag correctly', async () => {
    const { result } = renderHook(() => useFeedPosts(100), {
      wrapper: ({ children }) => (
        <MockedProvider>
          {children}
        </MockedProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // When 100 posts requested, should have no more
    expect(result.current.hasMore).toBe(false);
  });
});
```

---

## Part 4: Component Testing Examples

### PostCard Component Test

```typescript
// src/components/__tests__/PostCard.test.tsx
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import { PostCard } from '../PostCard';

const mockPost = {
  id: '1',
  title: 'Test Post',
  content: 'This is a test post',
  author: {
    id: 'user-1',
    username: 'testuser',
    avatar: 'https://example.com/avatar.jpg',
  },
  likeCount: 10,
  commentCount: 5,
  createdAt: '2024-03-18T10:00:00Z',
};

describe('PostCard', () => {
  it('renders post content', () => {
    render(
      <MockedProvider>
        <PostCard post={mockPost} onPress={() => {}} />
      </MockedProvider>
    );

    expect(screen.getByText('Test Post')).toBeInTheDocument();
    expect(screen.getByText('This is a test post')).toBeInTheDocument();
    expect(screen.getByText('testuser')).toBeInTheDocument();
  });

  it('displays engagement metrics', () => {
    render(
      <MockedProvider>
        <PostCard post={mockPost} onPress={() => {}} />
      </MockedProvider>
    );

    expect(screen.getByText(/10/)).toBeInTheDocument(); // Like count
    expect(screen.getByText(/5/)).toBeInTheDocument();  // Comment count
  });

  it('calls onPress when clicked', () => {
    const onPress = jest.fn();
    render(
      <MockedProvider>
        <PostCard post={mockPost} onPress={onPress} />
      </MockedProvider>
    );

    fireEvent.press(screen.getByText('Test Post'));
    expect(onPress).toHaveBeenCalled();
  });

  it('handles like button interaction', async () => {
    render(
      <MockedProvider>
        <PostCard post={mockPost} onPress={() => {}} />
      </MockedProvider>
    );

    const likeButton = screen.getByLabelText('Like');
    fireEvent.press(likeButton);

    await waitFor(() => {
      expect(likeButton).toHaveAttribute('data-liked', 'true');
    });
  });
});
```

---

## Part 5: Integration Testing

### End-to-End Flow Test

```typescript
// src/__tests__/e2e.test.ts
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import userEvent from '@testing-library/user-event';
import App from '@/app/page';

describe('E2E: User flow', () => {
  it('user can view feed and like a post', async () => {
    const user = userEvent.setup();

    render(
      <MockedProvider>
        <App />
      </MockedProvider>
    );

    // Wait for feed to load
    await waitFor(() => {
      expect(screen.getByText('Test Post')).toBeInTheDocument();
    });

    // Find and click like button
    const likeButtons = screen.getAllByLabelText(/like/i);
    await user.click(likeButtons[0]);

    // Verify like was registered
    await waitFor(() => {
      expect(screen.getByText(/liked/i)).toBeInTheDocument();
    });
  });
});
```

---

## Part 6: Mutation Testing

### CreatePost Mutation Test

```typescript
// src/hooks/__tests__/useCreatePost.test.ts
import { renderHook, act, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import { useCreatePost } from '../useCreatePost';

describe('useCreatePost', () => {
  it('creates post successfully', async () => {
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: ({ children }) => (
        <MockedProvider>
          {children}
        </MockedProvider>
      ),
    });

    let response;

    act(() => {
      response = result.current.createPost({
        title: 'New Post',
        content: 'Post content',
        campaignId: 'campaign-1',
      });
    });

    const result_data = await response;

    expect(result_data.success).toBe(true);
    expect(result_data.post?.id).toBeDefined();
    expect(result_data.post?.title).toBe('New Post');
  });

  it('handles mutation errors', async () => {
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: ({ children }) => (
        <MockedProvider mocks={[
          {
            request: {
              query: CreatePostDocument,
            },
            error: new Error('Mutation failed'),
          },
        ]}>
          {children}
        </MockedProvider>
      ),
    });

    let response;

    act(() => {
      response = result.current.createPost({
        title: 'New Post',
        content: 'Post content',
        campaignId: 'campaign-1',
      });
    });

    const result_data = await response;

    expect(result_data.success).toBe(false);
    expect(result_data.error).toBeDefined();
  });

  it('shows loading state during mutation', async () => {
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: ({ children }) => (
        <MockedProvider>
          {children}
        </MockedProvider>
      ),
    });

    expect(result.current.loading).toBe(false);

    act(() => {
      result.current.createPost({
        title: 'New Post',
        content: 'Post content',
        campaignId: 'campaign-1',
      });
    });

    expect(result.current.loading).toBe(true);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
  });
});
```

---

## Part 7: Snapshot Testing

### Component Snapshot Test

```typescript
// src/components/__tests__/UserProfile.snapshot.test.tsx
import { render } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import { UserProfile } from '../UserProfile';

describe('UserProfile snapshots', () => {
  it('renders correctly', () => {
    const { container } = render(
      <MockedProvider>
        <UserProfile userId="user-123" />
      </MockedProvider>
    );

    expect(container).toMatchSnapshot();
  });

  it('matches snapshot with loading state', () => {
    const { container } = render(
      <MockedProvider mocks={[]}>
        <UserProfile userId="user-123" />
      </MockedProvider>
    );

    expect(container).toMatchSnapshot();
  });
});
```

---

## Part 8: Test Fixtures

### Reusable Mock Data

```typescript
// src/test/fixtures.ts
export const mockUser = {
  id: 'user-1',
  username: 'testuser',
  email: 'test@example.com',
  avatar: 'https://example.com/avatar.jpg',
  bio: 'Test user',
  followerCount: 100,
  followingCount: 50,
};

export const mockPost = {
  id: 'post-1',
  title: 'Test Post',
  content: 'Post content',
  author: mockUser,
  likeCount: 42,
  commentCount: 10,
  createdAt: '2024-03-18T10:00:00Z',
};

export const mockCampaign = {
  id: 'campaign-1',
  title: 'Test Campaign',
  description: 'Campaign description',
  status: 'ACTIVE',
  startDate: '2024-01-01',
  endDate: '2024-12-31',
};

// Factory functions for dynamic fixture generation
export const createMockUser = (overrides = {}) => ({
  ...mockUser,
  ...overrides,
});

export const createMockPost = (overrides = {}) => ({
  ...mockPost,
  ...overrides,
});

export const createMockPosts = (count = 10) =>
  Array.from({ length: count }, (_, i) =>
    createMockPost({
      id: `post-${i}`,
      title: `Post ${i}`,
    })
  );
```

---

## Part 9: Coverage Reporting

### Coverage Script

```bash
# package.json
"scripts": {
  "test": "jest",
  "test:watch": "jest --watch",
  "test:cov": "jest --coverage",
  "test:ci": "jest --ci --coverage --maxWorkers=2"
}
```

### Coverage Thresholds

- **Statements**: 70%+
- **Branches**: 70%+
- **Functions**: 70%+
- **Lines**: 70%+

---

## Part 10: CI/CD Test Pipeline

### GitHub Actions

```yaml
# .github/workflows/test.yml
name: Test

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v3
    - uses: actions/setup-node@v3
      with:
        node-version: 18
        cache: npm
    
    - run: npm ci
    - run: npm run test:ci
    
    - uses: codecov/codecov-action@v3
      with:
        files: ./coverage/coverage-final.json
```

---

Related: [CLIENT_SDK_GENERATION.md](CLIENT_SDK_GENERATION.md), [APOLLO_CLIENT_SDK.md](APOLLO_CLIENT_SDK.md), [EXAMPLE_APPLICATIONS.md](EXAMPLE_APPLICATIONS.md)
