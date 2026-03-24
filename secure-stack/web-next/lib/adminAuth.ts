export type AdminAuthSession = {
  accessToken: string;
  refreshToken: string;
  role: string;
};

const STORAGE_KEY = 'viralvine.admin.auth';

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length < 2) {
    return null;
  }

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function parseRoleFromAccessToken(accessToken: string): string {
  const payload = decodeJwtPayload(accessToken);
  const role = payload?.role;
  return typeof role === 'string' ? role : '';
}

export function canModerate(role: string): boolean {
  return role === 'admin' || role === 'moderator';
}

export function loadAdminSession(): AdminAuthSession | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as AdminAuthSession;
    if (!parsed.accessToken || !parsed.refreshToken || !parsed.role) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function saveAdminSession(session: AdminAuthSession): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function clearAdminSession(): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.sessionStorage.removeItem(STORAGE_KEY);
}