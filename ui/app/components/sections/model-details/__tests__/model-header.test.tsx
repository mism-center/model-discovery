import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { userQueryKey } from '~/api/auth/user';
import type { components } from '~/api/generated/schema';
import {
  buildErrorResponse,
  buildModelDetail,
  buildUser,
} from '~/test/factories';
import { deferred } from '~/test/deferred';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { ModelHeader } from '../model-header';

type Overrides = Partial<components['schemas']['ModelDetailResponse']>;

function renderHeader(
  overrides: Overrides = {},
  options: Parameters<typeof renderWithProviders>[1] = {}
) {
  return renderWithProviders(
    <ModelHeader model={buildModelDetail(overrides)} />,
    { url: '/models/model-1', path: '/models/:id', ...options }
  );
}

const crumbs = () => screen.getByRole('navigation', { name: 'Breadcrumbs' });
const signInButton = () =>
  screen.queryByRole('button', { name: 'Sign in to run' });

describe('ModelHeader', () => {
  it('shows the model name as the page heading', () => {
    renderHeader({ name: 'HIV Latency Model' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
  });

  describe('breadcrumbs', () => {
    it('link back to Home and Search', () => {
      renderHeader();
      expect(
        within(crumbs()).getByRole('link', { name: 'Home' })
      ).toHaveAttribute('href', '/');
      expect(
        within(crumbs()).getByRole('link', { name: 'Search' })
      ).toHaveAttribute('href', '/search');
    });

    it('end with the model name as the current page', () => {
      renderHeader({ name: 'HIV Latency Model' });
      expect(
        within(crumbs()).getByRole('link', { name: 'HIV Latency Model' })
      ).toHaveAttribute('aria-current', 'page');
    });

    it('show a 72-character name in full', () => {
      const name = 'A'.repeat(72);
      renderHeader({ name });
      expect(within(crumbs()).getByRole('link', { name })).toBeInTheDocument();
      expect(within(crumbs()).queryByTitle(name)).not.toBeInTheDocument();
    });

    it('truncate a longer name, keeping the full name in its title and heading', () => {
      const name = 'A'.repeat(73);
      renderHeader({ name });
      expect(within(crumbs()).getByTitle(name)).toHaveTextContent(/^A{71}…$/);
      expect(
        screen.getByRole('heading', { level: 1, name })
      ).toBeInTheDocument();
    });

    it('drop trailing whitespace before the ellipsis', () => {
      const name = `${'A'.repeat(70)} ${'B'.repeat(10)}`;
      renderHeader({ name });
      expect(within(crumbs()).getByTitle(name)).toHaveTextContent(/^A{70}…$/);
    });
  });

  describe('description', () => {
    it('is shown in preference to the short description', () => {
      renderHeader({
        description: 'Long description.',
        short_description: 'Short summary.',
      });
      expect(screen.getByText('Long description.')).toBeInTheDocument();
      expect(screen.queryByText('Short summary.')).not.toBeInTheDocument();
    });

    it('falls back to the short description when there is no description', () => {
      renderHeader({ description: '', short_description: 'Short summary.' });
      expect(screen.getByText('Short summary.')).toBeInTheDocument();
    });
  });

  describe('tags', () => {
    it('show scales then domains as chips that link to a filtered search', () => {
      renderHeader({
        model_scales: ['Tissue', 'Cellular'],
        domains: ['Immunology'],
      });
      expect(
        screen
          .getAllByRole('link', { name: /^Search models where/ })
          .map((link) => link.getAttribute('href'))
      ).toEqual([
        '/search?model_scales=Tissue',
        '/search?model_scales=Cellular',
        '/search?domains=Immunology',
      ]);
    });

    it.each([
      [{ model_scales: ['Tissue'] }, '/search?model_scales=Tissue'],
      [{ domains: ['Immunology'] }, '/search?domains=Immunology'],
    ])('show the one tag list a model records (%j)', (tags, href) => {
      renderHeader(tags);
      expect(
        screen
          .getAllByRole('link', { name: /^Search models where/ })
          .map((link) => link.getAttribute('href'))
      ).toEqual([href]);
    });

    it("render no stray '0' when both tag lists are empty", () => {
      renderHeader({ model_scales: [], domains: [] });
      expect(screen.queryByText('0')).not.toBeInTheDocument();
      expect(
        screen.queryAllByRole('link', { name: /^Search models where/ })
      ).toHaveLength(0);
    });
  });

  describe('badges', () => {
    it('mark a runnable model as Executable', () => {
      renderHeader({ env_build_status: 'runnable' });
      expect(screen.getByText('Executable')).toBeInTheDocument();
    });

    it('mark a model whose environment is not runnable as Non-executable', () => {
      renderHeader({ env_build_status: 'building' });
      expect(screen.getByText('Non-executable')).toBeInTheDocument();
      expect(screen.queryByText('Executable')).not.toBeInTheDocument();
    });

    it("show the model's registration status", () => {
      renderHeader({ registration_status: 'rejected' });
      expect(screen.getByText('Rejected')).toBeInTheDocument();
    });

    it('show the repository an imported model came from', () => {
      renderHeader({ source_repository: 'biomodels' });
      expect(screen.getByText('biomodels')).toBeInTheDocument();
    });
  });

  describe('sign in to run', () => {
    it('is offered, returning to this model, to an anonymous visitor on a runnable model', () => {
      renderHeader({ env_build_status: 'runnable' });
      expect(signInButton()).toHaveAttribute(
        'href',
        '/api/auth/login?return_to_key=model&return_to_id=model-1'
      );
    });

    it("carries the page's query string through sign-in", () => {
      renderHeader(
        { env_build_status: 'runnable' },
        { url: '/models/model-1?tab=files' }
      );
      expect(signInButton()).toHaveAttribute(
        'href',
        '/api/auth/login?return_to_key=model&return_to_id=model-1&return_to_query=tab%3Dfiles'
      );
    });

    it('is not offered on a model that cannot run', () => {
      renderHeader({ env_build_status: 'building' });
      expect(signInButton()).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Run model' })
      ).not.toBeInTheDocument();
    });

    it('is hidden while the session is still resolving', async () => {
      const gate = deferred();
      server.use(
        http.get('/api/auth/me', async ({ response }) => {
          await gate.promise;
          return response(401).json(
            buildErrorResponse({ code: 'unauthenticated' })
          );
        })
      );
      const { queryClient } = renderHeader({ env_build_status: 'runnable' });
      expect(signInButton()).toBeInTheDocument();
      act(() => {
        void queryClient.resetQueries({ queryKey: userQueryKey });
      });
      await waitFor(() => expect(signInButton()).toBeNull());
      gate.resolve();
      expect(
        await screen.findByRole('button', { name: 'Sign in to run' })
      ).toBeInTheDocument();
    });
  });

  describe('primary action', () => {
    it('is a labelled Run model button for a signed-in user who can run the model', () => {
      renderHeader(
        { env_build_status: 'runnable', can_execute: true },
        { user: buildUser() }
      );
      expect(
        screen.getByRole('button', { name: 'Run model' })
      ).toHaveTextContent('Run model');
      expect(signInButton()).toBeNull();
    });

    it('offers its owner Review, linking to the annotation review, while the model awaits review', () => {
      renderHeader(
        {
          id: 'model-1',
          owner: 'user-1',
          registration_status: 'pending_review',
        },
        { user: buildUser({ sub: 'user-1' }) }
      );
      expect(screen.getByRole('button', { name: 'Review' })).toHaveAttribute(
        'href',
        '/annotation-review?id=model-1'
      );
    });

    it('replaces the run controls with Review for the owner', () => {
      renderHeader(
        {
          owner: 'user-1',
          registration_status: 'pending_review',
          env_build_status: 'runnable',
          can_execute: true,
        },
        { user: buildUser({ sub: 'user-1' }) }
      );
      expect(
        screen.getByRole('button', { name: 'Review' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Run model' })
      ).not.toBeInTheDocument();
    });

    it('shows no Review to a signed-in user who does not own the model', () => {
      renderHeader(
        {
          owner: 'user-1',
          registration_status: 'pending_review',
          env_build_status: 'runnable',
          can_execute: true,
        },
        { user: buildUser({ sub: 'user-2' }) }
      );
      expect(
        screen.queryByRole('button', { name: 'Review' })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Run model' })
      ).toBeInTheDocument();
    });

    it('offers a signed-out visitor Sign in to run, not Review, on a model awaiting review', () => {
      renderHeader({
        owner: 'user-1',
        registration_status: 'pending_review',
        env_build_status: 'runnable',
      });
      expect(signInButton()).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Review' })
      ).not.toBeInTheDocument();
    });

    it('shows its owner no Review once the model is approved', () => {
      renderHeader(
        { owner: 'user-1', registration_status: 'approved' },
        { user: buildUser({ sub: 'user-1' }) }
      );
      expect(
        screen.queryByRole('button', { name: 'Review' })
      ).not.toBeInTheDocument();
    });
  });
});
