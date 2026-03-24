import axios, { AxiosInstance, InternalAxiosRequestConfig, AxiosError } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

export interface LoginResponse {
  success: boolean;
  token: string;
  refreshToken: string;
  user: {
    id: number;
    email: string;
    name: string;
    role: string;
  };
}

export interface CampaignResponse {
  success: boolean;
  data: {
    id: number;
    name: string;
    description: string;
    status: 'planned' | 'active' | 'completed';
    budget: number;
    start_date: string;
    end_date: string;
    performance?: {
      impressions: number;
      clicks: number;
      revenue: number;
      ctr: string;
      ecpm: string;
    };
  };
}

export interface CampaignsListResponse {
  campaigns: CampaignResponse['data'][];
  total: number;
  page: number;
}

export interface DashboardResponse {
  placements: number;
  impressions: number;
  clicks: number;
  revenue: number;
  ecpm: number;
  ctr: number;
}

export interface RevenueTrendsResponse {
  trends: Array<{
    date: string;
    revenue: number;
  }>;
}

export interface TopPlacementsResponse {
  placements: Array<{
    id: number;
    name: string;
    impressions: number;
    clicks: number;
    revenue: number;
  }>;
}

export class ApiClient {
  private client: AxiosInstance;
  private baseURL: string;

  constructor(baseURL?: string) {
    this.baseURL = baseURL || Constants.expoConfig?.extra?.apiUrl || 'http://localhost:3001';

    this.client = axios.create({
      baseURL: this.baseURL,
      timeout: 10000,
    });

    // Add token to requests
    this.client.interceptors.request.use(
      async (config: InternalAxiosRequestConfig) => {
        const token = await AsyncStorage.getItem('authToken');
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
      },
      (error: AxiosError) => Promise.reject(error)
    );

    // Handle token refresh on 401
    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const originalRequest = (error.config as InternalAxiosRequestConfig & { _retry?: boolean }) || {};

        if (error.response?.status === 401 && !originalRequest._retry) {
          originalRequest._retry = true;

          try {
            const refreshToken = await AsyncStorage.getItem('refreshToken');
            if (refreshToken) {
              const response = await this.client.post('/api/auth/refresh', {
                refreshToken,
              });

              await AsyncStorage.setItem('authToken', response.data.token);
              originalRequest.headers.Authorization = `Bearer ${response.data.token}`;
              return this.client(originalRequest);
            }
          } catch (refreshError) {
            // Refresh failed, clear tokens
            await AsyncStorage.removeItem('authToken');
            await AsyncStorage.removeItem('refreshToken');
            // Could trigger logout action here
          }
        }

        return Promise.reject(error);
      }
    );
  }

  // Authentication
  async login(email: string, password: string): Promise<LoginResponse> {
    const response = await this.client.post<LoginResponse>('/api/auth/login', {
      email,
      password,
    });
    
    // Store tokens
    await AsyncStorage.setItem('authToken', response.data.token);
    await AsyncStorage.setItem('refreshToken', response.data.refreshToken);
    await AsyncStorage.setItem('user', JSON.stringify(response.data.user));

    return response.data;
  }

  async logout(): Promise<void> {
    try {
      await this.client.post('/api/auth/logout');
    } catch (error) {
      // Continue logout even if API call fails
    }

    // Clear stored tokens
    await AsyncStorage.removeItem('authToken');
    await AsyncStorage.removeItem('refreshToken');
    await AsyncStorage.removeItem('user');
  }

  async verifyToken(): Promise<boolean> {
    try {
      await this.client.get('/api/auth/verify');
      return true;
    } catch (error: unknown) {
      return false;
    }
  }

  // Campaigns
  async getCampaigns(
    page: number = 1,
    limit: number = 20,
    status?: string
  ): Promise<CampaignsListResponse> {
    const params: Record<string, number | string> = { page, limit };
    if (status) params.status = status;

    const response = await this.client.get<CampaignsListResponse>('/api/campaigns', { params });
    return response.data.data || response.data;
  }

  async getCampaignById(id: number): Promise<CampaignResponse> {
    const response = await this.client.get<CampaignResponse>(`/api/campaigns/${id}`);
    return response.data;
  }

  // Dashboard
  async getDashboardOverview(days: number = 30): Promise<DashboardResponse> {
    const response = await this.client.get<DashboardResponse>(
      '/api/admin/dashboard/overview',
      { params: { days } }
    );
    return response.data;
  }

  async getRevenueTrends(days: number = 30): Promise<RevenueTrendsResponse> {
    const response = await this.client.get<RevenueTrendsResponse>('/api/admin/dashboard/revenue-trends', {
      params: { days },
    });
    return response.data;
  }

  async getTopPlacements(limit: number = 10): Promise<TopPlacementsResponse> {
    const response = await this.client.get<TopPlacementsResponse>('/api/admin/dashboard/top-placements', {
      params: { limit },
    });
    return response.data;
  }

  // Ad Events
  async recordAdEvent(placementId: string, event: string, revenue?: number): Promise<Record<string, unknown>> {
    const response = await this.client.post<Record<string, unknown>>('/api/ads/events', {
      placement_id: placementId,
      event,
      revenue: revenue || 0,
      network: 'mobile_app',
    });
    return response.data;
  }

  // Error handling
  getErrorMessage(error: unknown): string {
    if (axios.isAxiosError(error)) {
      return error.response?.data?.message || error.message || 'An error occurred';
    }
    return 'An unexpected error occurred';
  }
}

export const apiClient = new ApiClient();
