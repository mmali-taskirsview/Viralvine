import Link from 'next/link';
import { useRouter } from 'next/router';
import { useAuthStore } from '@/lib/store';

export function Navigation() {
  const router = useRouter();
  const { logout } = useAuthStore();

  const navItems = [
    { label: 'Dashboard', href: '/dashboard' },
    { label: 'Campaigns', href: '/campaigns' },
    { label: 'Analytics', href: '/analytics' },
    { label: 'Users', href: '/users' },
    { label: 'Settings', href: '/settings' },
  ];

  return (
    <nav className="bg-slate-900 text-white shadow-lg">
      <div className="max-w-7xl mx-auto px-4">
        <div className="flex justify-between items-center py-4">
          <Link href="/dashboard" className="text-2xl font-bold">
            ViralVine Admin
          </Link>
          <div className="flex gap-8">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-2 rounded ${
                  router.pathname === item.href
                    ? 'bg-blue-600'
                    : 'hover:bg-slate-700'
                }`}
              >
                {item.label}
              </Link>
            ))}
            <button
              onClick={() => {
                logout();
                router.push('/login');
              }}
              className="px-3 py-2 rounded hover:bg-red-600"
            >
              Logout
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}

export function MetricCard({
  title,
  value,
  format = 'number',
}: {
  title: string;
  value: number | string;
  format?: 'number' | 'currency' | 'percent';
}) {
  let formatted = value;

  if (format === 'currency' && typeof value === 'number') {
    formatted = `$${value.toFixed(2)}`;
  } else if (format === 'percent' && typeof value === 'number') {
    formatted = `${value.toFixed(2)}%`;
  }

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <p className="text-gray-600 text-sm font-medium">{title}</p>
      <p className="text-3xl font-bold text-slate-900 mt-2">{formatted}</p>
    </div>
  );
}

export function LoadingSpinner() {
  return (
    <div className="flex items-center justify-center py-8">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
    </div>
  );
}

export function ErrorAlert({ message }: { message: string }) {
  return (
    <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded mb-4">
      {message}
    </div>
  );
}

export function SuccessAlert({ message }: { message: string }) {
  return (
    <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded mb-4">
      {message}
    </div>
  );
}
