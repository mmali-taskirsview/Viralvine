# ViralVine - Contributor Guide

Welcome to ViralVine! This guide explains how to contribute to the project, understand the codebase, and follow our development practices.

**For New Team Members:** Start with [Developer Quick Start](DEVELOPER_QUICK_START.md) first, then read this guide.

---

## 📋 Table of Contents

1. [Project Overview](#project-overview)
2. [Development Setup](#development-setup)
3. [Project Structure](#project-structure)
4. [Code Style & Standards](#code-style--standards)
5. [Git Workflow](#git-workflow)
6. [Writing Code](#writing-code)
7. [Testing Your Changes](#testing-your-changes)
8. [Submitting Changes](#submitting-changes)
9. [Code Review Process](#code-review-process)
10. [Common Tasks](#common-tasks)
11. [Getting Help](#getting-help)

---

## Project Overview

**ViralVine** is a full-stack platform for crowdsourced reporting on local issues and positive news.

### Tech Stack
- **Backend:** Rust + Axum framework (REST API)
- **Frontend:** Next.js + React + TypeScript
- **Mobile:** React Native + Expo
- **Database:** PostgreSQL 16
- **Cache:** Redis
- **Infrastructure:** Docker, Docker Compose

### Key Features
- 👤 User authentication (register, login, token refresh)
- 📋 Report submission (problems and positive news)
- 📱 Facebook post ingestion (moderated bulletins)
- 📊 Admin moderation dashboard
- 🔐 Security-first design (rate limiting, validation)

### Repository Structure
```
viralvine/
├── secure-stack/
│   ├── api-rust/           # Rust backend
│   ├── web-next/           # Next.js frontend
│   ├── mobile-expo/        # React Native mobile app
│   └── infra/              # Docker configurations
├── simple-backend/         # Alternative simpler backend
├── .github/                # GitHub Actions CI/CD
├── test_api_rust.js        # API test suite
├── [Documentation files]   # guides, README, etc.
└── RUN_PLATFORM.bat        # Windows startup script
```

---

## Development Setup

### Quick Start (5-10 minutes)

```bash
# Clone repository
git clone <repo-url>
cd viralvine/secure-stack

# Start database and cache
cd infra
docker-compose up -d
cd ..

# Setup and run backend
cd api-rust
cargo build
sqlx migrate run
cargo run

# Setup and run frontend (new terminal)
cd web-next
npm install
npm run dev

# API available at: http://localhost:8080
# Web available at: http://localhost:3000
```

### For Mobile Development
```bash
cd mobile-expo
npm install
npx expo start
```

### Full Setup Details
See [DEVELOPER_QUICK_START.md](DEVELOPER_QUICK_START.md)

---

## Project Structure

### Backend Organization

```
secure-stack/api-rust/
├── src/
│   ├── main.rs              # Application entry point
│   ├── lib.rs               # Library root
│   ├── config.rs            # Configuration management
│   ├── state.rs             # Application state (DB pool, etc)
│   ├── auth.rs              # Authentication logic
│   ├── models.rs            # Data models
│   ├── handlers/
│   │   ├── mod.rs           # Handler module root
│   │   ├── auth.rs          # Authentication endpoints
│   │   ├── health.rs        # Health check
│   │   ├── reports.rs       # Report endpoints
│   │   ├── ingestion.rs     # Facebook ingestion
│   │   ├── validation.rs    # Validation utilities
│   │   └── [more handlers]
│   ├── token_maintenance.rs # Token cleanup
│   └── bin/                 # CLI utilities
├── migrations/              # Database migrations
│   ├── 001_init.sql        # Initial schema
│   ├── 002_facebook.sql    # Facebook posts table
│   └── 003_optimize.sql    # Query optimizations
├── tests/                   # Integration tests
│   ├── auth_flow.rs
│   ├── token_cleanup.rs
│   └── ingestion_moderation.rs
├── Cargo.toml              # Rust dependencies
└── target/                 # Build output
```

### Frontend Organization

```
secure-stack/web-next/
├── app/                    # Next.js App Router
│   ├── layout.tsx          # Root layout
│   ├── page.tsx            # Home page
│   ├── admin/              # Admin pages
│   │   └── page.tsx
│   ├── submit/             # Report submission
│   │   └── page.tsx
│   └── globals.css         # Global styles
├── lib/
│   ├── adminAuth.ts        # Admin auth utility
│   └── [utilities]
├── package.json            # Dependencies
├── jest.config.js          # Test configuration
├── next.config.mjs         # Next.js config
└── tsconfig.json           # TypeScript config
```

### Key Files by Function

| Task | File Location |
|------|---------------|
| Add API endpoint | `src/handlers/[module].rs` |
| Modify database schema | `migrations/NNN_description.sql` |
| Add validation rule | `src/handlers/validation.rs` |
| Create frontend page | `app/[path]/page.tsx` |
| Update API type | `src/models.rs` |
| Configure environment | `.env` (or `.env.local` for frontend) |

---

## Code Style & Standards

### Rust

**Formatting (Automatic):**
```bash
cargo fmt
```

**Linting (Run before commit):**
```bash
cargo clippy -- -D warnings
```

**Naming Conventions:**
- Modules: `lowercase_with_underscores`
- Types/Structs: `PascalCase`
- Functions: `lowercase_with_underscores`
- Constants: `UPPERCASE_WITH_UNDERSCORES`

**Example:**
```rust
// Bad ❌
fn GetUserFromDb(user_id: i64) -> User { }
struct user_profile { }
const MAX_SIZE = 100;

// Good ✅
fn get_user_from_db(user_id: i64) -> User { }
struct UserProfile { }
const MAX_SIZE: usize = 100;
```

### TypeScript/JavaScript

**Formatting (Automatic):**
```bash
cd web-next
npm run format
```

**Linting:**
```bash
npm run lint
```

**Naming Conventions:**
- Components: `PascalCase`
- Functions: `camelCase`
- Types: `PascalCase`
- Constants: `UPPER_SNAKE_CASE` (or camelCase if mutable)

**Example:**
```typescript
// Bad ❌
const UserProfile = () => { }
const getUser_name = () => { }
const max_users = 100;

// Good ✅
const UserProfile = () => { }
const getUserName = () => { }
const MaxUsers = 100;
```

### SQL

**Naming Conventions:**
- Tables: `snake_case_plural` (users, audit_logs)
- Columns: `snake_case` (first_name, created_at)
- Indexes: `idx_table_columns` (idx_users_email)
- Constraints: `fk_table_ref` (fk_users_id)

---

## Git Workflow

### Branch Naming

```
feature/descriptive-name        # New feature
bugfix/issue-description        # Bug fix
docs/what-changed                # Documentation
test/what-youre-testing         # Tests
refactor/what-improved          # Refactoring
hotfix/critical-issue           # Production hotfix
```

**Examples:**
```
feature/facebook-ingestion
bugfix/rate-limit-overflow
docs/api-authentication
test/auth-handler-coverage
refactor/query-optimization
hotfix/csrf-token-validation
```

### Commit Message Format

```
<type>(<scope>): <subject>

<body>

<footer>
```

**Types:** feat, fix, docs, style, refactor, test, chore, perf

**Example:**
```
feat(auth): add refresh token rotation

When a user calls /auth/refresh endpoint:
- Issue new access token
- Issue new refresh token
- Revoke old refresh token
- Return both tokens in response

Fixes #234
```

### Workflow

```bash
# 1. Create feature branch from main
git checkout -b feature/your-feature

# 2. Make changes and test locally
# ... edit files ...
cargo test              # Rust tests
npm test                # JavaScript tests
npm run test:api        # API integration tests

# 3. Format and lint
cargo fmt && cargo clippy
npm run format && npm run lint

# 4. Commit with good message
git commit -am "feat(module): description"

# 5. Push branch
git push origin feature/your-feature

# 6. Create Pull Request on GitHub
# - Fill in PR template
# - Link related issues
# - Wait for CI checks to pass
# - Request review from 2+ developers

# 7. Address code review comments
# - Make requested changes
# - Push to same branch
# - Don't force-push (preserves review history)

# 8. Merge (maintainer responsibility)
# - Merge when: 2+ approvals AND all checks pass
# - Use "Squash and merge" to keep history clean
```

---

## Writing Code

### Best Practices

#### Rust Backend

**1. Always handle errors explicitly**
```rust
// Bad ❌
let user = get_user(id).unwrap(); // Panics if None

// Good ✅
let user = match get_user(id) {
    Ok(u) => u,
    Err(e) => {
        tracing::error!("Failed to get user {}: {}", id, e);
        return HttpResponse::InternalServerError().json(error_response);
    }
};
```

**2. Use structured logging**
```rust
// Bad ❌
println!("User {} logged in", username);

// Good ✅
tracing::info!(
    user_id = %user.id,
    username = %username,
    "User logged in successfully"
);
```

**3. Validate input thoroughly**
```rust
// Bad ❌
let username = req.username.clone(); // No validation

// Good ✅
if req.username.len() < 3 || req.username.len() > 50 {
    return errors.insert("username", "Must be 3-50 characters");
}
```

**4. Write testable code**
```rust
// Bad ❌
async fn handle_login(request: LoginRequest) -> HttpResponse {
    // Business logic mixed with HTTP details
    let user = sqlx::query_as!(User, "SELECT * FROM users...")
        .fetch_one(&pool)
        .await?;
    // ...
}

// Good ✅
// Separate business logic from HTTP
async fn authenticate_user(
    db: &PgPool,
    identifier: &str,
    password: &str,
) -> Result<User, ServiceError> {
    let user = sqlx::query_as!(User, "SELECT * FROM users...")
        .fetch_one(db)
        .await?;
    verify_password(password, &user.password_hash)?;
    Ok(user)
}

// Then use in handler
#[post("/auth/login")]
async fn login_handler(...) -> HttpResponse {
    match authenticate_user(&db, &req.identifier, &req.password).await {
        Ok(user) => { /* handle success */ }
        Err(e) => { /* handle error */ }
    }
}
```

#### TypeScript/React

**1. Use proper typing**
```typescript
// Bad ❌
const getUser = (id) => { }
const data = await fetch(url);

// Good ✅
interface User {
  id: number;
  username: string;
  email: string;
}

const getUser = (id: number): Promise<User> => { }
const data: ApiResponse<User> = await fetch(url);
```

**2. Handle loading and error states**
```typescript
// Bad ❌
const UserProfile = () => {
  const [user, setUser] = useState(null);
  useEffect(() => {
    fetch(`/api/users/me`).then(r => r.json()).then(setUser);
  }, []);
  return <div>{user?.name}</div>;
};

// Good ✅
const UserProfile = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  useEffect(() => {
    const loadUser = async () => {
      try {
        const res = await fetch(`/api/users/me`);
        if (!res.ok) throw new Error('Failed to load user');
        const data = await res.json();
        setUser(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setLoading(false);
      }
    };
    loadUser();
  }, []);
  
  if (loading) return <Spinner />;
  if (error) return <Error message={error} />;
  if (!user) return <Empty />;
  return <div>{user.name}</div>;
};
```

---

## Testing Your Changes

### Before Every Commit

```bash
# Run tests
cd secure-stack/api-rust
cargo test --all

cd ../web-next
npm test

# Check formatting
cargo fmt --check
npm run format:check

# Lint
cargo clippy -- -D warnings
npm run lint

# Run pre-commit hooks
pre-commit run --all-files
```

### Verify With Manual Testing

```bash
# Start all services
cd secure-stack/infra
docker-compose up -d

# Run your code
# Test the specific functionality you changed

# Run test suite
npm install axios chalk
node test_api_rust.js

# Should see: ✅ Tests passing
```

### Writing New Tests

**Rust example:**
```rust
#[tokio::test]
async fn test_register_validates_username_length() {
    // Arrange
    let db = setup_test_db().await;
    let request = RegisterRequest {
        username: "ab",  // Too short
        email: "test@example.com".to_string(),
        password: "Password123".to_string(),
    };
    
    // Act
    let response = register(&db, request).await;
    
    // Assert
    assert!(response.is_err());
    match response {
        Err(ValidationError { field, message }) => {
            assert_eq!(field, "username");
            assert!(message.contains("3-50 characters"));
        }
        _ => panic!("Expected validation error"),
    }
}
```

**TypeScript example:**
```typescript
describe('UserProfile Component', () => {
  it('displays loading state while fetching', () => {
    render(<UserProfile />);
    expect(screen.getByTestId('spinner')).toBeInTheDocument();
  });
  
  it('displays error message when fetch fails', async () => {
    global.fetch = jest.fn(() => 
      Promise.reject(new Error('Network error'))
    );
    render(<UserProfile />);
    await waitFor(() => {
      expect(screen.getByText(/Failed to load/i)).toBeInTheDocument();
    });
  });
});
```

---

## Submitting Changes

### Create a Pull Request

1. **Push your branch:**
   ```bash
   git push origin feature/your-feature
   ```

2. **Open PR on GitHub**
   - Title: `[feat/bugfix/docs] Brief description`
   - Description: Use the PR template (auto-filled)
   - Link related issues: `Closes #123`

3. **PR Template Checklist:**
   ```markdown
   ## Description
   Brief description of changes
   
   ## Type of Change
   - [ ] 🐛 Bug fix
   - [ ] ✨ New feature
   - [ ] 📚 Documentation
   - [ ] ♻️ Refactoring
   
   ## Testing
   - [ ] Unit tests added/updated
   - [ ] Integration tests pass
   - [ ] Manual testing performed
   - [ ] No breaking changes
   
   ## Checklist
   - [ ] Code follows style guidelines
   - [ ] Tests pass locally
   - [ ] No new warnings
   - [ ] Documentation updated
   ```

### Respond to Code Review

**Code review feedback is collaborative:**
```
✅ "Great idea, this approach is more efficient"
❓ "Can you explain why you chose this over X?"
❌ "This will cause issue Y, let's discuss alternatives"
```

**How to respond:**
- Don't take feedback personally
- Ask questions if unclear
- Suggest alternatives if you disagree
- Make changes and push to same branch
- Reply to each comment when addressed

Example:
```
Reviewer: "This could be optimized by using an index"

You: "Good catch! Actually, we added that index in migration #003.
Let me verify it's being used... Yes, confirmed in query plan.
Should we add a comment explaining this?"
```

---

## Common Tasks

### Adding a New API Endpoint

1. **Define the data model** in `src/models.rs`
   ```rust
   pub struct MyRequest {
       pub field: String,
   }
   
   pub struct MyResponse {
       pub result: String,
   }
   ```

2. **Add validation** to `src/handlers/validation.rs`
   ```rust
   pub fn validate_my_request(req: &MyRequest) -> Result<(), HashMap<String, Vec<String>>> {
       if req.field.len() < 3 {
           // Add error
       }
       Ok(())
   }
   ```

3. **Create handler** in `src/handlers/my_handler.rs`
   ```rust
   #[post("/my-endpoint")]
   pub async fn my_handler(
       State(state): State<AppState>,
       Json(req): Json<MyRequest>,
   ) -> impl IntoResponse {
       // Handle request
       Json(MyResponse { result: "ok".to_string() })
   }
   ```

4. **Register route** in `src/main.rs`
   ```rust
   let app = Router::new()
       .route("/my-endpoint", post(my_handler))
       .with_state(state);
   ```

5. **Add tests** to handler file
   ```rust
   #[tokio::test]
   async fn test_my_handler() { }
   ```

### Adding a Database Migration

1. **Create migration file:**
   ```bash
   sqlx migrate add my_migration_name
   ```

2. **Write SQL** in `migrations/NNN_my_migration_name.sql`
   ```sql
   -- Add column
   ALTER TABLE users ADD COLUMN bio TEXT;
   
   -- Create index
   CREATE INDEX idx_users_created_at ON users(created_at DESC);
   ```

3. **Test locally:**
   ```bash
   sqlx migrate run
   ```

4. **Verify schema:**
   ```bash
   psql -d viralvine -c "\dt"  # List tables
   psql -d viralvine -c "\di"  # List indexes
   ```

### Adding a Frontend Component

1. **Create component file:**
   ```bash
   touch app/components/MyComponent.tsx
   ```

2. **Write component:**
   ```typescript
   export interface MyComponentProps {
     title: string;
     onSubmit: (data: string) => void;
   }
   
   export const MyComponent: React.FC<MyComponentProps> = ({
     title,
     onSubmit,
   }) => {
     return (
       <div>
         <h1>{title}</h1>
         {/* Component JSX */}
       </div>
     );
   };
   ```

3. **Use in page:**
   ```typescript
   import { MyComponent } from './components/MyComponent';
   
   export default function Page() {
     return <MyComponent title="My Title" onSubmit={handleSubmit} />;
   }
   ```

4. **Add tests:**
   ```typescript
   describe('MyComponent', () => {
     it('renders title', () => {
       render(<MyComponent title="Test" onSubmit={jest.fn()} />);
       expect(screen.getByText('Test')).toBeInTheDocument();
     });
   });
   ```

---

## Getting Help

### Documentation to Review
1. **[DEVELOPER_QUICK_START.md](DEVELOPER_QUICK_START.md)** - Quick reference
2. **[API.md](API.md)** - API endpoint documentation
3. **[CODE_QUALITY.md](CODE_QUALITY.md)** - Implementation details
4. **[DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md)** - Database info
5. **[TESTING_QA.md](TESTING_QA.md)** - Testing procedures

### Team Communication
- **Slack:** #viralvine-dev (daily questions)
- **GitHub Discussions:** Architecture & design decisions
- **GitHub Issues:** Bug reports & feature requests
- **Weekly Standup:** Tuesdays 10 AM UTC

### Common Questions

**Q: How do I run just the auth tests?**
```bash
cargo test handlers::auth
```

**Q: How do I check if my code follows standards?**
```bash
cargo fmt && cargo clippy -- -D warnings
npm run format && npm run lint
```

**Q: How do I create a database backup?**
```bash
docker exec viralvine-postgres pg_dump -U postgres viralvine > backup.sql
```

**Q: How do I debug a failing test?**
```bash
# Run with output
RUST_BACKTRACE=1 cargo test -- --nocapture

# Run in release mode
cargo test --release
```

**Q: Can I commit without all tests passing?**
```
No - pre-commit hooks will prevent commits that fail tests.
You can skip with `git commit --no-verify` but this blocks PR merge.
```

---

## Code Review Checklist

**For reviewers, check:**

- ✅ Code follows style guidelines
- ✅ Tests added/updated
- ✅ No hardcoded values/secrets
- ✅ Error handling present
- ✅ Comments explain "why" not "what"
- ✅ No breaking API changes
- ✅ Database changes have migrations
- ✅ Performance impact considered
- ✅ Security implications reviewed

---

**Last Updated:** March 13, 2026
**Version:** 1.0.0
**Maintained By:** Engineering Team
