/**
 * State Management Tests
 * Tests for Zustand stores (Auth, Dashboard)
 */
import { create } from 'zustand';

// Mock store definitions
interface AuthState {
  isAuthenticated: boolean;
  user: { email: string; role: string } | null;
  setAuthenticated: (value: boolean, user?: any) => void;
  logout: () => void;
}

interface DashboardState {
  timeframe: '7d' | '14d' | '30d' | '90d';
  selectedNetwork: string;
  selectedStatus: string;
  setTimeframe: (tf: '7d' | '14d' | '30d' | '90d') => void;
  setSelectedNetwork: (network: string) => void;
  setSelectedStatus: (status: string) => void;
}

const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: false,
  user: null,
  setAuthenticated: (value, user) =>
    set({ isAuthenticated: value, user: user || null }),
  logout: () => set({ isAuthenticated: false, user: null }),
}));

const useDashboardStore = create<DashboardState>((set) => ({
  timeframe: '30d',
  selectedNetwork: 'all',
  selectedStatus: 'active',
  setTimeframe: (tf) => set({ timeframe: tf }),
  setSelectedNetwork: (network) => set({ selectedNetwork: network }),
  setSelectedStatus: (status) => set({ selectedStatus: status }),
}));

describe('Auth Store', () => {
  beforeEach(() => {
    const { logout } = useAuthStore.getState();
    logout();
  });

  test('initial state is unauthenticated', () => {
    const { isAuthenticated, user } = useAuthStore.getState();
    expect(isAuthenticated).toBe(false);
    expect(user).toBeNull();
  });

  test('setAuthenticated sets user and authenticated state', () => {
    const testUser = { email: 'admin@viralvine.com', role: 'admin' };
    const { setAuthenticated } = useAuthStore.getState();

    setAuthenticated(true, testUser);

    const { isAuthenticated, user } = useAuthStore.getState();
    expect(isAuthenticated).toBe(true);
    expect(user?.email).toBe('admin@viralvine.com');
    expect(user?.role).toBe('admin');
  });

  test('logout clears authentication state', () => {
    const { setAuthenticated, logout } = useAuthStore.getState();

    setAuthenticated(true, { email: 'user@example.com', role: 'operator' });
    logout();

    const { isAuthenticated, user } = useAuthStore.getState();
    expect(isAuthenticated).toBe(false);
    expect(user).toBeNull();
  });

  test('setAuthenticated without user parameter sets user to null', () => {
    const { setAuthenticated } = useAuthStore.getState();

    setAuthenticated(true, { email: 'test@example.com', role: 'analyst' });
    setAuthenticated(false);

    const { user } = useAuthStore.getState();
    expect(user).toBeNull();
  });
});

describe('Dashboard Store', () => {
  beforeEach(() => {
    const { setTimeframe, setSelectedNetwork, setSelectedStatus } =
      useDashboardStore.getState();
    setTimeframe('30d');
    setSelectedNetwork('all');
    setSelectedStatus('active');
  });

  test('initial state has correct defaults', () => {
    const { timeframe, selectedNetwork, selectedStatus } =
      useDashboardStore.getState();
    expect(timeframe).toBe('30d');
    expect(selectedNetwork).toBe('all');
    expect(selectedStatus).toBe('active');
  });

  test('setTimeframe updates timeframe', () => {
    const { setTimeframe } = useDashboardStore.getState();

    setTimeframe('90d');

    const { timeframe } = useDashboardStore.getState();
    expect(timeframe).toBe('90d');
  });

  test('setSelectedNetwork updates network filter', () => {
    const { setSelectedNetwork } = useDashboardStore.getState();

    setSelectedNetwork('facebook');

    const { selectedNetwork } = useDashboardStore.getState();
    expect(selectedNetwork).toBe('facebook');
  });

  test('setSelectedStatus updates status filter', () => {
    const { setSelectedStatus } = useDashboardStore.getState();

    setSelectedStatus('completed');

    const { selectedStatus } = useDashboardStore.getState();
    expect(selectedStatus).toBe('completed');
  });

  test('multiple state changes are independent', () => {
    const { setTimeframe, setSelectedNetwork, setSelectedStatus } =
      useDashboardStore.getState();

    setTimeframe('7d');
    let state = useDashboardStore.getState();
    expect(state.timeframe).toBe('7d');
    expect(state.selectedNetwork).toBe('all');

    setSelectedNetwork('google');
    state = useDashboardStore.getState();
    expect(state.timeframe).toBe('7d');
    expect(state.selectedNetwork).toBe('google');

    setSelectedStatus('planned');
    state = useDashboardStore.getState();
    expect(state.timeframe).toBe('7d');
    expect(state.selectedNetwork).toBe('google');
    expect(state.selectedStatus).toBe('planned');
  });
});
