import { create } from 'zustand';

export interface AuthState {
  isAuthenticated: boolean;
  user: any | null;
  setAuthenticated: (authenticated: boolean, user?: any) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: false,
  user: null,
  setAuthenticated: (authenticated, user) =>
    set({ isAuthenticated: authenticated, user }),
  logout: () => set({ isAuthenticated: false, user: null }),
}));

export interface DashboardState {
  timeframe: number;
  selectedNetwork?: string;
  filterStatus?: string;
  setTimeframe: (days: number) => void;
  setSelectedNetwork: (network?: string) => void;
  setFilterStatus: (status?: string) => void;
}

export const useDashboardStore = create<DashboardState>((set) => ({
  timeframe: 30,
  selectedNetwork: undefined,
  filterStatus: undefined,
  setTimeframe: (days) => set({ timeframe: days }),
  setSelectedNetwork: (network) => set({ selectedNetwork: network }),
  setFilterStatus: (status) => set({ filterStatus: status }),
}));
