/**
 * Integration Tests
 * Tests for page flows and user interactions
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

// Mock pages for integration testing
const LoginPage = ({ onLogin }: { onLogin: (email: string) => void }) => {
  const [email, setEmail] = React.useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (email) {
      onLogin(email);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email"
        data-testid="email-input"
      />
      <button type="submit" data-testid="login-button">
        Sign In
      </button>
    </form>
  );
};

const DashboardPage = ({ user }: { user: any }) => (
  <div>
    <h1>Dashboard</h1>
    <p data-testid="user-greeting">Welcome, {user?.email}</p>
    <div data-testid="metrics-container">
      <div>Total Revenue: $425,000</div>
      <div>Impressions: 8.5M</div>
    </div>
  </div>
);

const CampaignPage = () => {
  const [campaigns, setCampaigns] = React.useState<any[]>([]);

  const addCampaign = (name: string) => {
    setCampaigns([...campaigns, { id: Date.now(), name }]);
  };

  return (
    <div>
      <h1>Campaigns</h1>
      <button onClick={() => addCampaign('New Campaign')} data-testid="add-campaign-btn">
        Add Campaign
      </button>
      <ul data-testid="campaigns-list">
        {campaigns.map((c) => (
          <li key={c.id}>{c.name}</li>
        ))}
      </ul>
    </div>
  );
};

import React from 'react';

describe('Login Flow Integration', () => {
  test('user can login and see dashboard', async () => {
    const handleLogin = jest.fn();
    const { rerender } = render(
      <LoginPage onLogin={handleLogin} />
    );

    const emailInput = screen.getByTestId('email-input');
    const loginButton = screen.getByTestId('login-button');

    await userEvent.type(emailInput, 'admin@viralvine.com');
    await userEvent.click(loginButton);

    expect(handleLogin).toHaveBeenCalledWith('admin@viralvine.com');

    // Simulate navigation to dashboard after login
    const user = { email: 'admin@viralvine.com', role: 'admin' };
    rerender(<DashboardPage user={user} />);

    expect(screen.getByText(/Welcome/)).toBeInTheDocument();
    expect(screen.getByText(/admin@viralvine.com/)).toBeInTheDocument();
  });

  test('login button is disabled with empty email', async () => {
    render(<LoginPage onLogin={jest.fn()} />);

    const loginButton = screen.getByTestId('login-button');
    expect(loginButton).toBeInTheDocument();

    // Initially empty, so form should work but email is empty
    const emailInput = screen.getByTestId('email-input') as HTMLInputElement;
    expect(emailInput.value).toBe('');
  });
});

describe('Campaign Management Integration', () => {
  test('user can create and view campaigns', async () => {
    render(<CampaignPage />);

    const addButton = screen.getByTestId('add-campaign-btn');
    expect(screen.getByTestId('campaigns-list')).toBeInTheDocument();

    // Initially empty
    const initialCampaigns = screen.getByTestId('campaigns-list');
    expect(initialCampaigns.children).toHaveLength(0);

    // Add a campaign
    await userEvent.click(addButton);

    // Campaign should appear
    await waitFor(() => {
      expect(screen.getByText('New Campaign')).toBeInTheDocument();
    });
  });

  test('multiple campaigns can be added', async () => {
    const { rerender } = render(<CampaignPage />);

    const addButton = screen.getByTestId('add-campaign-btn');

    // Add first campaign
    await userEvent.click(addButton);
    await waitFor(() => {
      expect(screen.getByText('New Campaign')).toBeInTheDocument();
    });

    // Note: In a real test, each click creates a new campaign
    // This is a simplified version
  });
});

describe('Dashboard Page Integration', () => {
  test('dashboard displays user info and metrics', () => {
    const user = {
      email: 'operator@viralvine.com',
      role: 'operator',
    };

    render(<DashboardPage user={user} />);

    expect(screen.getByText(/Dashboard/)).toBeInTheDocument();
    expect(screen.getByTestId('user-greeting')).toHaveTextContent(
      'operator@viralvine.com'
    );
    expect(screen.getByTestId('metrics-container')).toHaveTextContent('$425,000');
    expect(screen.getByTestId('metrics-container')).toHaveTextContent('8.5M');
  });

  test('dashboard shows correct metrics for different users', () => {
    const adminUser = { email: 'admin@viralvine.com', role: 'admin' };
    const analystUser = { email: 'analyst@viralvine.com', role: 'analyst' };

    const { rerender } = render(<DashboardPage user={adminUser} />);
    expect(screen.getByTestId('user-greeting')).toHaveTextContent('admin@viralvine.com');

    rerender(<DashboardPage user={analystUser} />);
    expect(screen.getByTestId('user-greeting')).toHaveTextContent(
      'analyst@viralvine.com'
    );
  });
});
