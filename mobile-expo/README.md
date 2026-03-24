# ViralVine Mobile App

React Native/Expo mobile application for ViralVine ad management platform.

## Features

- **Authentication**: Secure JWT-based login and token management
- **Dashboard**: Real-time KPIs and performance metrics
- **Campaign Management**: View and manage advertising campaigns
- **Campaign Details**: Detailed performance analytics per campaign
- **User Profile**: Account information and settings
- **Responsive Design**: Optimized for both iOS and Android
- **Offline Support**: Token caching with AsyncStorage
- **Error Handling**: Comprehensive error handling and user feedback

## Project Structure

```
src/
├── api.ts                          # API client for backend communication
├── AuthContext.tsx                 # Authentication state management
├── App.tsx                         # Main app component with navigation
└── screens/
    ├── LoginScreen.tsx             # User authentication
    ├── DashboardScreen.tsx         # KPIs and metrics
    ├── CampaignsScreen.tsx         # Campaign list view
    ├── CampaignDetailScreen.tsx    # Campaign detailed view
    ├── ProfileScreen.tsx           # User profile and settings
    └── SplashLoadingScreen.tsx     # Loading screen
```

## Prerequisites

- Node.js 18+ and npm
- Expo CLI: `npm install -g expo-cli`
- iOS Simulator (macOS) or Android Emulator
- Expo Go app on physical device (optional)

## Installation

### 1. Install Dependencies

```bash
npm install
```

### 2. Environment Setup

Create `.env.local` file (optional):

```bash
EXPO_PUBLIC_API_URL=http://localhost:3001
```

### 3. Start Development Server

```bash
# Start Expo development server
npm start

# Then choose platform:
# iOS: press 'i'
# Android: press 'a'
# Web: press 'w'
```

## Available Scripts

```bash
# Start development server
npm start

# Run on iOS (requires macOS)
npm run ios

# Run on Android
npm run android

# Run on web
npm run web

# Run tests
npm test

# Watch tests
npm run test:watch

# Type checking
npm run type-check

# Linting
npm run lint
```

## Authentication

### Demo Credentials

- **Email**: admin@viralvine.com
- **Password**: password123

### How Authentication Works

1. User enters credentials on LoginScreen
2. ApiClient sends credentials to `/api/auth/login`
3. Backend returns JWT token + refresh token
4. Tokens stored in AsyncStorage
5. Token automatically attached to all API requests
6. Automatic token refresh on 401 response
7. User redirected to Dashboard on successful login

## API Integration

### ApiClient Features

- Automatic token injection in headers
- Token refresh interceptor
- Error handling and retry logic
- Type-safe responses
- Base URL configuration via Expo constants

### Supported Endpoints

- **Auth**: Login, verify, refresh
- **Campaigns**: List, detail view
- **Dashboard**: Overview, trends, placements
- **Ad Events**: Event recording (for tracking)

### Usage Example

```typescript
import { apiClient } from './api';

// Login
await apiClient.login('user@example.com', 'password');

// Get campaigns
const { campaigns } = await apiClient.getCampaigns(1, 20);

// Get dashboard metrics
const overview = await apiClient.getDashboardOverview(30);
```

## Navigation Structure

```
AppStack (Authenticated)
├── Dashboard (Tab)
├── Campaigns (Tab)
│   ├── CampaignsList
│   └── CampaignDetail
└── Profile (Tab)

AuthStack (Unauthenticated)
└── Login
```

## Styling

- **Framework**: React Native StyleSheet
- **Design System**: Blue (#3b82f6) primary color
- **Colors**:
  - Primary: #3b82f6 (Blue)
  - Text: #1f2937 (Dark Gray)
  - Secondary: #6b7280 (Light Gray)
  - Success: #10b981 (Green)
  - Danger: #ef4444 (Red)

## State Management

- **Auth State**: React Context (AuthContext)
- **Local State**: React hooks (useState)
- **Persistence**: AsyncStorage

## Performance Optimization

- Lazy loading campaign lists
- Image caching (if implemented)
- Debounced search (if implemented)
- Optimized re-renders with memoization

## Error Handling

- Network error detection
- User-friendly error messages
- Automatic logout on auth failure
- Error recovery strategies

## Testing

```bash
# Run all tests
npm test

# Watch mode
npm run test:watch

# Coverage report
jest --coverage
```

### Test Coverage Areas

- Authentication flow
- API client integration
- Component rendering
- Navigation flows

## Building for Production

### iOS Build

```bash
eas build --platform ios

# Or submit to App Store
eas submit --platform ios
```

### Android Build

```bash
eas build --platform android

# Or submit to Google Play
eas submit --platform android
```

## Known Issues

- Notifications not yet implemented
- Dark mode toggle non-functional (UI only)
- Registration endpoint not implemented

## Future Enhancements

- [x] Authentication
- [x] Dashboard
- [x] Campaign management
- [ ] Push notifications
- [ ] Offline sync
- [ ] Ad event tracking
- [ ] Advanced analytics
- [ ] Data export (CSV)
- [ ] Dark mode implementation
- [ ] Multi-language support

## Deployment

### Development

```bash
eas build --platform all --profile preview
eas submit --platform all --profile preview
```

### Production

```bash
eas build --platform all --profile production
eas submit --platform ios
eas submit --platform android
```

## Documentation

- [Expo Documentation](https://docs.expo.dev)
- [React Native Documentation](https://reactnative.dev)
- [React Navigation Documentation](https://reactnavigation.org)

## Support

For issues and feature requests, please visit the main repository issue tracker.

## License

MIT License - See LICENSE file for details
