import { act, screen, waitFor, within } from '@testing-library/react';
import { Link } from 'react-router';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { userQueryKey } from '~/api/auth/user';
import { deferred } from '~/test/deferred';
import { buildUser } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { Header } from '../header';

const LOGOUT_URL =
  'https://auth.test/realms/mism/protocol/openid-connect/logout?id_token_hint=abc';
const SEARCH_BOX = { name: 'Search models & data...' };

function accountButton() {
  return screen.getByRole('button', { name: 'Account menu' });
}

function searchBox() {
  return screen.getByRole('textbox', SEARCH_BOX);
}

async function openAccountMenu(
  user: ReturnType<typeof renderWithProviders>['user']
) {
  await user.click(accountButton());
  return screen.findByRole('menu', { name: 'Account menu' });
}

describe('Header', () => {
  it('links the MISM wordmark to the home page', () => {
    renderWithProviders(<Header />);

    expect(screen.getByRole('link', { name: 'MISM' })).toHaveAttribute(
      'href',
      '/'
    );
  });

  describe('navigation links', () => {
    it('shows only Discover and About to a signed-out visitor', () => {
      renderWithProviders(<Header />, { url: '/' });

      expect(screen.getByRole('button', { name: 'Discover' })).toBeVisible();
      expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute(
        'href',
        '/about'
      );
      for (const name of [
        'Upload',
        'My Runs',
        'Annotation Review',
        'Image Review',
      ]) {
        expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
      }
    });

    it('adds My Runs and Annotation Review for a signed-in user without roles', () => {
      renderWithProviders(<Header />, { user: buildUser() });

      expect(screen.getByRole('link', { name: 'My Runs' })).toHaveAttribute(
        'href',
        '/runs'
      );
      expect(
        screen.getByRole('link', { name: 'Annotation Review' })
      ).toHaveAttribute('href', '/pending-reviews');
      expect(
        screen.queryByRole('link', { name: 'Upload' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Image Review' })
      ).not.toBeInTheDocument();
    });

    it('shows Upload to a signed-in uploader', () => {
      renderWithProviders(<Header />, {
        user: buildUser(),
        capabilities: { uploader: true },
      });

      expect(screen.getByRole('link', { name: 'Upload' })).toHaveAttribute(
        'href',
        '/upload'
      );
      expect(
        screen.queryByRole('link', { name: 'Image Review' })
      ).not.toBeInTheDocument();
    });

    it('shows Image Review to a signed-in image checker', () => {
      renderWithProviders(<Header />, {
        user: buildUser(),
        capabilities: { image_checker: true },
      });

      expect(
        screen.getByRole('link', { name: 'Image Review' })
      ).toHaveAttribute('href', '/image-review');
      expect(
        screen.queryByRole('link', { name: 'Upload' })
      ).not.toBeInTheDocument();
    });

    it('marks the link for the current page', () => {
      renderWithProviders(<Header />, { url: '/runs', user: buildUser() });

      expect(screen.getByRole('link', { name: 'My Runs' })).toHaveAttribute(
        'aria-current',
        'page'
      );
      expect(screen.getByRole('link', { name: 'About' })).not.toHaveAttribute(
        'aria-current'
      );
    });

    it('offers Search, Assistant and Catalog under Discover', async () => {
      const { user } = renderWithProviders(<Header />);

      await user.click(screen.getByRole('button', { name: 'Discover' }));
      const menu = await screen.findByRole('menu', { name: 'Discover' });

      const items = within(menu).getAllByRole('menuitem');
      expect(items).toHaveLength(3);
      expect(items[0]).toHaveAccessibleName('Search');
      expect(items[0]).toHaveAttribute('href', '/search');
      expect(items[1]).toHaveAccessibleName('Assistant');
      expect(items[1]).toHaveAttribute('href', '/chat');
      expect(items[2]).toHaveAccessibleName('Catalog');
      expect(items[2]).toHaveAttribute('href', '/catalog');
    });
  });

  describe('account', () => {
    it('points Sign in at the login endpoint with a return to the current page', () => {
      renderWithProviders(<Header />, { url: '/search?q=hiv' });

      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
        'href',
        '/api/auth/login?return_to_key=search&return_to_query=q%3Dhiv'
      );
      expect(
        screen.queryByRole('button', { name: 'Account menu' })
      ).not.toBeInTheDocument();
    });

    it('shows neither Sign in nor the account menu while the session is loading', async () => {
      const gate = deferred();
      let requested = false;
      server.use(
        http.get('/api/auth/me', async ({ response }) => {
          requested = true;
          await gate.promise;
          return response(200).json(buildUser());
        })
      );
      const { queryClient } = renderWithProviders(<Header />);
      act(() => {
        void queryClient.resetQueries({ queryKey: userQueryKey });
      });

      await waitFor(() => expect(requested).toBe(true));

      expect(
        screen.queryByRole('link', { name: 'Sign in' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Account menu' })
      ).not.toBeInTheDocument();

      gate.resolve();
      expect(
        await screen.findByRole('button', { name: 'Account menu' })
      ).toBeVisible();
    });

    it("shows the account button with the user's initials instead of Sign in", () => {
      renderWithProviders(<Header />, { user: buildUser() });

      expect(within(accountButton()).getByText('AL')).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Sign in' })
      ).not.toBeInTheDocument();
    });

    it('uses a single initial for a one-word name', () => {
      renderWithProviders(<Header />, { user: buildUser({ name: 'Ada' }) });

      expect(within(accountButton()).getByText('A')).toBeInTheDocument();
    });

    it('takes the first and last initials of a padded multi-word name, in capitals', () => {
      renderWithProviders(<Header />, {
        user: buildUser({ name: '  grace   brewster hopper ' }),
      });

      expect(within(accountButton()).getByText('GH')).toBeInTheDocument();
    });

    it("shows the user's name and email in the account menu", async () => {
      const { user } = renderWithProviders(<Header />, { user: buildUser() });

      const menu = await openAccountMenu(user);

      expect(within(menu).getByText('Ada Lovelace')).toBeInTheDocument();
      expect(within(menu).getByText('ada@example.org')).toBeInTheDocument();
      expect(
        within(menu).getByRole('menuitem', { name: 'Sign out' })
      ).toBeInTheDocument();
    });

    it('falls back to the username when the user has no name', async () => {
      const { user } = renderWithProviders(<Header />, {
        user: buildUser({ name: null, preferred_username: 'grace' }),
      });

      expect(within(accountButton()).getByText('GR')).toBeInTheDocument();
      const menu = await openAccountMenu(user);
      expect(within(menu).getByText('grace')).toBeInTheDocument();
      expect(within(menu).getByText('ada@example.org')).toBeInTheDocument();
    });

    it('falls back to the email, shown once, when there is no name or username', async () => {
      const { user } = renderWithProviders(<Header />, {
        user: buildUser({ name: null, preferred_username: null }),
      });

      expect(within(accountButton()).getByText('AD')).toBeInTheDocument();
      const menu = await openAccountMenu(user);
      expect(within(menu).getAllByText('ada@example.org')).toHaveLength(1);
    });

    it('falls back to the subject id when the user has no name, username or email', async () => {
      const { user } = renderWithProviders(<Header />, {
        user: buildUser({ name: null, preferred_username: null, email: null }),
      });

      expect(within(accountButton()).getByText('US')).toBeInTheDocument();
      const menu = await openAccountMenu(user);
      expect(within(menu).getByText('user-1')).toBeInTheDocument();
    });

    it('signs out through the API and follows the end-session URL', async () => {
      let calls = 0;
      server.use(
        http.post('/api/auth/logout', ({ response }) => {
          calls += 1;
          return response(200).json({ end_session_url: LOGOUT_URL });
        })
      );
      const { user } = renderWithProviders(<Header />, { user: buildUser() });
      const assign = vi.fn();
      vi.stubGlobal('location', { assign });

      await user.click(accountButton());
      await user.click(
        await screen.findByRole('menuitem', { name: 'Sign out' })
      );

      await waitFor(() => expect(assign).toHaveBeenCalledWith(LOGOUT_URL));
      expect(calls).toBe(1);
    });
  });

  describe('search bar', () => {
    it('shows no search box or AI Mode button away from the search page', () => {
      renderWithProviders(<Header />, { url: '/runs' });

      expect(screen.queryByRole('textbox', SEARCH_BOX)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'AI Mode' })
      ).not.toBeInTheDocument();
    });

    it('shows the search box on the search page, filled with the current query', () => {
      renderWithProviders(<Header />, { url: '/search?q=hiv' });

      expect(searchBox()).toHaveValue('hiv');
    });

    it('recognises the search page whatever the case of its path', () => {
      renderWithProviders(<Header />, { url: '/SEARCH?q=hiv' });

      expect(searchBox()).toHaveValue('hiv');
    });

    it('recognises the search page with a trailing slash', () => {
      renderWithProviders(<Header />, { url: '/search/?q=hiv' });

      expect(searchBox()).toHaveValue('hiv');
    });

    it('searches for the submitted text', async () => {
      const { user, location } = renderWithProviders(<Header />, {
        url: '/search?q=hiv',
      });

      await user.clear(searchBox());
      await user.type(searchBox(), 'tuberculosis{Enter}');

      expect(location().pathname).toBe('/search');
      expect(new URLSearchParams(location().search).get('q')).toBe(
        'tuberculosis'
      );
    });

    it('searches without a full page load', async () => {
      const { user } = renderWithProviders(<Header />, {
        url: '/search?q=hiv',
      });
      const submits: Event[] = [];
      const record = (event: Event) => submits.push(event);
      document.addEventListener('submit', record);
      onTestFinished(() => document.removeEventListener('submit', record));

      await user.type(searchBox(), ' latency{Enter}');

      expect(submits).toHaveLength(1);
      expect(submits[0].defaultPrevented).toBe(true);
    });

    it('removes the query when an empty search is submitted', async () => {
      const { user, location } = renderWithProviders(<Header />, {
        url: '/search?q=hiv',
      });

      await user.clear(searchBox());
      await user.type(searchBox(), '{Enter}');

      expect(location().pathname).toBe('/search');
      expect(location().search).toBe('');
    });

    it('does not search while typing', async () => {
      const { user, location } = renderWithProviders(<Header />, {
        url: '/search?q=hiv',
      });

      await user.type(searchBox(), ' latency');

      expect(searchBox()).toHaveValue('hiv latency');
      expect(location().search).toBe('?q=hiv');
    });

    it('follows the URL when the query changes elsewhere', async () => {
      const { user } = renderWithProviders(
        <>
          <Header />
          <Link to="/search?q=tuberculosis">Next search</Link>
        </>,
        { url: '/search?q=hiv' }
      );

      await user.click(screen.getByRole('link', { name: 'Next search' }));

      expect(searchBox()).toHaveValue('tuberculosis');
    });

    it('clears the box without changing the search', async () => {
      const { user, location } = renderWithProviders(<Header />, {
        url: '/search?q=hiv',
      });

      await user.click(screen.getByRole('button', { name: 'clear input' }));

      expect(searchBox()).toHaveValue('');
      expect(location().search).toBe('?q=hiv');
    });

    it('opens the assistant from AI Mode', async () => {
      const { user, location } = renderWithProviders(<Header />, {
        url: '/search?q=hiv',
      });

      await user.click(screen.getByRole('button', { name: 'AI Mode' }));

      expect(location().pathname).toBe('/chat');
    });
  });
});
