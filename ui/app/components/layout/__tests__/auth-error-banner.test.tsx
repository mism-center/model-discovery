import { screen, within } from '@testing-library/react';
import { ScrollRestoration, useNavigationType } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { AuthErrorBanner } from '../auth-error-banner';

function NavigationType() {
  return <output aria-label="Navigation type">{useNavigationType()}</output>;
}

describe('AuthErrorBanner', () => {
  it.each([
    '/search?q=hiv',
    '/search?auth_error_description=Login%20cancelled',
  ])('renders nothing without an auth_error param (%s)', (url) => {
    renderWithProviders(<AuthErrorBanner />, { url });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("shows a Sign-in failed alert with the provider's description", () => {
    renderWithProviders(<AuthErrorBanner />, {
      url: '/?auth_error=access_denied&auth_error_description=Login%20cancelled',
    });

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Sign-in failed')).toBeInTheDocument();
    expect(within(alert).getByText('Login cancelled')).toBeInTheDocument();
    expect(within(alert).queryByText('access_denied')).not.toBeInTheDocument();
  });

  it.each([
    '/?auth_error=access_denied',
    '/?auth_error=access_denied&auth_error_description=',
  ])(
    'falls back to the error code when there is no description (%s)',
    (url) => {
      renderWithProviders(<AuthErrorBanner />, { url });

      expect(
        within(screen.getByRole('alert')).getByText('access_denied')
      ).toBeInTheDocument();
    }
  );

  it('dismissing removes the auth params and keeps the rest of the URL', async () => {
    const { user, location } = renderWithProviders(<AuthErrorBanner />, {
      url: '/search?q=hiv&auth_error=access_denied&auth_error_description=Login%20cancelled',
    });

    await user.click(
      within(screen.getByRole('alert')).getByRole('button', { name: 'Close' })
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(location().pathname).toBe('/search');
    expect(location().search).toBe('?q=hiv');
  });

  it('dismissing leaves the scroll position alone', async () => {
    const { user, location } = renderWithProviders(
      <>
        <AuthErrorBanner />
        <ScrollRestoration />
      </>,
      { url: '/search?q=hiv&auth_error=access_denied' }
    );
    const scrollTo = vi.spyOn(globalThis, 'scrollTo');

    await user.click(
      within(screen.getByRole('alert')).getByRole('button', { name: 'Close' })
    );

    expect(location().search).toBe('?q=hiv');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('dismissing replaces the history entry rather than adding one', async () => {
    const { user } = renderWithProviders(
      <>
        <AuthErrorBanner />
        <NavigationType />
      </>,
      { url: '/search?q=hiv&auth_error=access_denied' }
    );

    await user.click(
      within(screen.getByRole('alert')).getByRole('button', { name: 'Close' })
    );

    expect(
      screen.getByRole('status', { name: 'Navigation type' })
    ).toHaveTextContent('REPLACE');
  });
});
