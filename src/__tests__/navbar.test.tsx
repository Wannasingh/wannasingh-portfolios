import React from 'react';
import { render, screen } from '@testing-library/react';
import Header from '@/components/navbar';

jest.mock('next/navigation', () => ({
  usePathname: () => '/blog',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

const mockAuth = { status: 'anonymous', user: null, logout: jest.fn() };
jest.mock('@/contexts/auth-context', () => ({
  useAuth: () => mockAuth,
}));

describe('Navbar Component', () => {
  it('renders the wordmark and the site links', () => {
    render(<Header />);
    expect(screen.getByText('wannasingh')).toBeInTheDocument();
    for (const name of ['Work', 'Blog', 'About', 'Contact']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
  });

  it('marks the current section as active', () => {
    render(<Header />);
    expect(screen.getByRole('link', { name: 'Blog' })).toHaveClass('text-foreground');
    expect(screen.getByRole('link', { name: 'Work' })).toHaveClass('text-muted-foreground');
  });

  it('shows the login icon to anonymous visitors', () => {
    render(<Header />);
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
  });
});
