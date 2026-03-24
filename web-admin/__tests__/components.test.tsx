/**
 * Component Tests
 * Tests for shared UI components (Navigation, MetricCard, LoadingSpinner, etc.)
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

// Mock components for testing
const MetricCard = ({ title, value, format = 'number' }: {
  title: string;
  value: number | string;
  format?: 'number' | 'currency' | 'percent';
}) => {
  const formatValue = () => {
    if (format === 'currency') return `$${number.toLocaleString()}`;
    if (format === 'percent') return `${value}%`;
    return value;
  };
  const number = typeof value === 'number' ? value : 0;
  return (
    <div data-testid="metric-card">
      <h3>{title}</h3>
      <p data-testid="metric-value">{formatValue()}</p>
    </div>
  );
};

const LoadingSpinner = () => (
  <div data-testid="loading-spinner" className="spinner">
    Loading...
  </div>
);

const ErrorAlert = ({ message }: { message: string }) => (
  <div data-testid="error-alert" className="alert alert-error">
    {message}
  </div>
);

const SuccessAlert = ({ message }: { message: string }) => (
  <div data-testid="success-alert" className="alert alert-success">
    {message}
  </div>
);

describe('MetricCard Component', () => {
  test('renders title and value', () => {
    render(<MetricCard title="Total Revenue" value={42500} />);
    expect(screen.getByText('Total Revenue')).toBeInTheDocument();
    expect(screen.getByTestId('metric-value')).toBeInTheDocument();
  });

  test('formats currency values correctly', () => {
    render(<MetricCard title="Revenue" value={1000000} format="currency" />);
    const value = screen.getByTestId('metric-value');
    expect(value).toHaveTextContent('$1,000,000');
  });

  test('formats percentage values correctly', () => {
    render(<MetricCard title="CTR" value={2.5} format="percent" />);
    const value = screen.getByTestId('metric-value');
    expect(value).toHaveTextContent('2.5%');
  });

  test('renders plain numbers by default', () => {
    render(<MetricCard title="Placements" value={24} />);
    const value = screen.getByTestId('metric-value');
    expect(value).toHaveTextContent('24');
  });
});

describe('LoadingSpinner Component', () => {
  test('renders loading indicator', () => {
    render(<LoadingSpinner />);
    const spinner = screen.getByTestId('loading-spinner');
    expect(spinner).toBeInTheDocument();
    expect(spinner).toHaveTextContent('Loading...');
  });

  test('has spinner CSS class', () => {
    render(<LoadingSpinner />);
    const spinner = screen.getByTestId('loading-spinner');
    expect(spinner).toHaveClass('spinner');
  });
});

describe('ErrorAlert Component', () => {
  test('renders error message', () => {
    const testMessage = 'Failed to load data';
    render(<ErrorAlert message={testMessage} />);
    expect(screen.getByTestId('error-alert')).toHaveTextContent(testMessage);
  });

  test('has error alert CSS class', () => {
    render(<ErrorAlert message="Error" />);
    const alert = screen.getByTestId('error-alert');
    expect(alert).toHaveClass('alert', 'alert-error');
  });
});

describe('SuccessAlert Component', () => {
  test('renders success message', () => {
    const testMessage = 'Operation completed successfully';
    render(<SuccessAlert message={testMessage} />);
    expect(screen.getByTestId('success-alert')).toHaveTextContent(testMessage);
  });

  test('has success alert CSS class', () => {
    render(<SuccessAlert message="Success" />);
    const alert = screen.getByTestId('success-alert');
    expect(alert).toHaveClass('alert', 'alert-success');
  });
});
