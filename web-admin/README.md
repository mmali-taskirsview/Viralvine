# ViralVine Admin Dashboard

A modern, full-featured Next.js admin dashboard for managing ad campaigns, users, and analytics for the ViralVine platform.

## Features

✅ **Dashboard** — Real-time KPIs, revenue trends, top placements
✅ **Campaigns** — Create, manage, and track ad campaigns
✅ **Analytics** — Detailed network and placement performance analysis
✅ **Users** — User management with role-based access control
✅ **Responsive Design** — Works on desktop, tablet, and mobile
✅ **Real-time Charts** — Interactive visualizations with Recharts

## Tech Stack

- **Framework**: Next.js 14 with TypeScript
- **Styling**: Tailwind CSS
- **Charts**: Recharts
- **State Management**: Zustand
- **HTTP Client**: Axios
- **Forms**: React Hook Form

## Getting Started

### Prerequisites

- Node.js 18+ (LTS recommended)
- npm or yarn package manager

### Installation

```bash
# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local

# Update API endpoints in .env.local
NEXT_PUBLIC_API_BASE_URL=http://localhost:3001
NEXT_PUBLIC_RUST_API_BASE_URL=http://localhost:8000
```

### Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Build

```bash
npm run build
npm start
```

### Type Checking

```bash
npm run type-check
```

## Project Structure

```
src/
├── components/
│   ├── common.tsx          # Shared UI components
│   ├── layout.tsx          # Main layout wrapper
├── lib/
│   ├── api.ts             # API client and endpoints
│   ├── store.ts           # Zustand state management
├── pages/
│   ├── _app.tsx           # Next.js app wrapper
│   ├── login.tsx          # Login page
│   ├── dashboard.tsx      # Main dashboard
│   ├── campaigns.tsx      # Campaign management
│   ├── users.tsx          # User management
│   └── analytics.tsx      # Analytics pages
├── styles/
│   └── globals.css        # Global styles
```

## API Integration

The dashboard connects to:

### Node.js Backend (http://localhost:3001)
- Campaign management: `GET/POST /api/campaigns`
- User management: `GET/POST/PATCH /api/users`
- Dashboard analytics: `GET /api/admin/dashboard/*`

### Rust API (http://localhost:8000)
- Ad events: `POST /ads/events`
- Ad stats: `GET /ads/stats/*`
- Dashboard: `GET /ads/dashboard/*`

## Environment Variables

```env
# .env.local
NEXT_PUBLIC_API_BASE_URL=http://localhost:3001
NEXT_PUBLIC_RUST_API_BASE_URL=http://localhost:8000
```

## Pages

### Dashboard
- Real-time system overview
- Key performance indicators
- Revenue trends graph
- Top performing placements table
- Configurable time range (7/14/30/90 days)

### Campaigns
- List all campaigns with filtering
- Create new campaigns
- View campaign details
- Track campaign performance metrics
- Campaign status tracking (planned/active/completed)

### Analytics
- Network performance analysis
- Placement revenue comparison
- CTR and eCPM metrics
- Distribution pie charts
- Detailed performance tables

### Users
- User list with role management
- Create new users
- Delete users
- Role-based filtering (admin, operator, analyst, viewer)

## Styling

The project uses Tailwind CSS for styling with custom color scheme:
- Primary: Blue (#3b82f6)
- Secondary: Green (#10b981)
- Danger: Red (#ef4444)
- Warning: Amber (#f59e0b)

## Security Features

- Secure headers (X-Content-Type-Options, X-Frame-Options, X-XSS-Protection)
- CORS configuration
- Input validation
- Safe routing with authentication checks (mock implementation)

## Authentication

Currently uses mock authentication. To implement real authentication:

1. Replace the login handler in `pages/login.tsx` with API call
2. Store JWT tokens in secure HTTP-only cookies
3. Add middleware to protect routes
4. Update API client to include authentication headers

## Performance Optimization

- Next.js image optimization
- Code splitting and lazy loading
- CSS-in-JS with Tailwind (no runtime overhead)
- Optimized chart rendering with React.memo
- API request debouncing

## Browser Support

- Chrome/Edge (latest 2 versions)
- Firefox (latest 2 versions)
- Safari (latest 2 versions)
- Mobile browsers (iOS Safari, Chrome Mobile)

## License

MIT License - See LICENSE file for details

## Support

For issues or questions, please open a GitHub issue or contact the development team.
