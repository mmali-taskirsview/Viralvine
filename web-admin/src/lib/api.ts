import axios from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3001';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// API types
export interface Campaign {
  id: number;
  name: string;
  description?: string;
  start_date: string;
  end_date: string;
  budget: number;
  status: string;
  placements: string[];
  created_at: string;
}

export interface DashboardOverview {
  timeframe_days: number;
  total_placements: number;
  active_placements: number;
  total_impressions: number;
  total_clicks: number;
  total_rewards: number;
  total_revenue: number;
  active_networks: number;
  active_days: number;
  ctr: number;
  ecpm: number;
  revenue_per_day: number;
}

export interface PlacementStats {
  placement_id: string;
  impressions: number;
  clicks: number;
  rewards: number;
  revenue: number;
  ctr: number;
  ecpm: number;
}

export interface RevenueTrend {
  date: string;
  impressions: number;
  clicks: number;
  revenue: number;
  ecpm: number;
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
}

// Campaign APIs
export async function getCampaigns(status?: string, limit: number = 50, offset: number = 0) {
  const params = new URLSearchParams();
  if (status) params.append('status', status);
  params.append('limit', limit.toString());
  params.append('offset', offset.toString());

  const response = await apiClient.get(`/api/campaigns?${params.toString()}`);
  return response.data;
}

export async function getCampaign(id: number) {
  const response = await apiClient.get(`/api/campaigns/${id}`);
  return response.data;
}

export async function createCampaign(data: Partial<Campaign>) {
  const response = await apiClient.post('/api/campaigns', data);
  return response.data;
}

export async function updateCampaign(id: number, data: Partial<Campaign>) {
  const response = await apiClient.patch(`/api/campaigns/${id}`, data);
  return response.data;
}

// Dashboard APIs
export async function getDashboardOverview(days: number = 30) {
  const response = await apiClient.get(`/api/admin/dashboard/overview?days=${days}`);
  return response.data;
}

export async function getRevenueTrends(days: number = 30) {
  const response = await apiClient.get(`/api/admin/dashboard/revenue-trends?days=${days}`);
  return response.data;
}

export async function getTopPlacements(limit: number = 10) {
  const response = await apiClient.get(`/api/admin/dashboard/top-placements?limit=${limit}`);
  return response.data;
}

// User APIs
export async function getUsers(role?: string, status?: string, limit: number = 50, offset: number = 0) {
  const params = new URLSearchParams();
  if (role) params.append('role', role);
  if (status) params.append('status', status);
  params.append('limit', limit.toString());
  params.append('offset', offset.toString());

  const response = await apiClient.get(`/api/users?${params.toString()}`);
  return response.data;
}

export async function getUser(id: number) {
  const response = await apiClient.get(`/api/users/${id}`);
  return response.data;
}

export async function createUser(data: Partial<User>) {
  const response = await apiClient.post('/api/users', data);
  return response.data;
}

export async function updateUser(id: number, data: Partial<User>) {
  const response = await apiClient.patch(`/api/users/${id}`, data);
  return response.data;
}

export async function deleteUser(id: number) {
  const response = await apiClient.delete(`/api/users/${id}`);
  return response.data;
}
