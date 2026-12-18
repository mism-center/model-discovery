import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { components } from '~/api/generated/schema';
import {
  buildErrorResponse,
  buildModelDetail,
  buildModelRunsResponse,
  buildResourceFilesResponse,
  buildUser,
} from '~/test/factories';
import { deferred } from '~/test/deferred';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { ModelDetailsSection } from '../model-details';

type ModelDetail = components['schemas']['ModelDetailResponse'];

const MODEL = buildModelDetail({ id: 'model-1', name: 'HIV Latency Model' });

afterEach(() => {
  history.replaceState(null, '', '/');
  onlineManager.setOnline(true);
});

function serveModel(model: ModelDetail, seen?: string[]) {
  server.use(
    http.get('/api/v1/models/{model_id}', ({ params, response }) => {
      seen?.push(params.model_id);
      return response(200).json(model);
    })
  );
}

function serveModelFailure(status: number, error = {}) {
  server.use(
    http.get('/api/v1/models/{model_id}', ({ response }) =>
      response.untyped(errorResponse(status, error))
    )
  );
}

function serveFiles(seen?: string[]) {
  server.use(
    http.get(
      '/api/v1/resources/{resource_id}/files',
      ({ params, response }) => {
        seen?.push(params.resource_id);
        return response(200).json(buildResourceFilesResponse());
      }
    )
  );
}

function serveRuns(seen?: string[]) {
  server.use(
    http.get('/api/v1/models/{model_id}/runs', ({ params, response }) => {
      seen?.push(params.model_id);
      return response(200).json(buildModelRunsResponse());
    })
  );
}

function renderPage(options: { modelId?: string; signedIn?: boolean } = {}) {
  const { modelId = 'model-1', signedIn = false } = options;
  return renderWithProviders(<ModelDetailsSection modelId={modelId} />, {
    url: `/models/${modelId}`,
    path: '/models/:id',
    user: signedIn ? buildUser() : undefined,
  });
}

const pageTitle = () => screen.findByRole('heading', { level: 1 });
const nav = () => screen.getByRole('navigation', { name: 'On this page' });
const navLinks = () => within(nav()).getAllByRole('link');
const sectionTitles = () =>
  screen
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent);

const SIGNED_OUT_SECTIONS = [
  'Model characterization',
  'Biology',
  'Explore entry points',
  'Inputs & outputs',
  'Execution',
  'Files',
  'Provenance',
];
const SIGNED_IN_SECTIONS = [
  'Model characterization',
  'Biology',
  'Explore entry points',
  'Inputs & outputs',
  'Execution',
  'Files',
  'Run history',
  'Provenance',
];

const COMPUTE_MODEL = {
  cpu_cores: 4,
  parallelism: '',
  typical_runtime_unit: '',
};

function rectTopFor(target: string) {
  return function (this: Element) {
    const top = this.id === target ? 0 : 1000;
    return {
      top,
      bottom: top,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: top,
      toJSON: () => ({}),
    } as DOMRect;
  };
}

describe('ModelDetailsSection', () => {
  describe('loading', () => {
    it('requests the model named by modelId and shows it as the page title', async () => {
      const seen: string[] = [];
      serveModel(
        buildModelDetail({ id: 'model-42', name: 'Lymph Node Model' }),
        seen
      );
      serveFiles();
      renderPage({ modelId: 'model-42' });
      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: 'Lymph Node Model',
        })
      ).toBeInTheDocument();
      expect(seen).toEqual(['model-42']);
    });

    it('shows placeholders for the page and the nav rail while the model loads', async () => {
      const gate = deferred();
      server.use(
        http.get('/api/v1/models/{model_id}', async ({ response }) => {
          await gate.promise;
          return response(200).json(MODEL);
        })
      );
      serveFiles();
      renderPage();
      expect(screen.getAllByRole('generic', { busy: true })).toHaveLength(2);
      expect(
        screen.queryByRole('heading', { level: 1 })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('navigation', { name: 'On this page' })
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      gate.resolve();
      await pageTitle();
    });

    it('keeps the placeholders up while offline, then loads the model once back online', async () => {
      onlineManager.setOnline(false);
      serveModel(MODEL);
      serveFiles();
      renderPage();
      expect(screen.getAllByRole('generic', { busy: true })).toHaveLength(2);
      act(() => onlineManager.setOnline(true));
      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: 'HIV Latency Model',
        })
      ).toBeInTheDocument();
    });
  });

  describe('sections', () => {
    it('renders the header and every section in reading order for a signed-out visitor', async () => {
      serveModel(MODEL);
      serveFiles();
      renderPage();
      await screen.findByRole('heading', {
        level: 1,
        name: 'HIV Latency Model',
      });
      expect(sectionTitles()).toEqual(SIGNED_OUT_SECTIONS);
    });

    it('adds Run history between Files and Provenance for a signed-in user', async () => {
      serveModel(MODEL);
      serveFiles();
      serveRuns();
      renderPage({ signedIn: true });
      await pageTitle();
      expect(sectionTitles()).toEqual(SIGNED_IN_SECTIONS);
    });

    it('loads the file listing for the same model id', async () => {
      const files: string[] = [];
      serveModel(buildModelDetail({ id: 'model-42' }));
      serveFiles(files);
      renderPage({ modelId: 'model-42' });
      await screen.findByRole('heading', { name: 'No files' });
      expect(files).toEqual(['model-42']);
    });

    it("loads the viewer's run history for the same model id when signed in", async () => {
      const runs: string[] = [];
      serveModel(buildModelDetail({ id: 'model-42' }));
      serveFiles();
      serveRuns(runs);
      renderPage({ modelId: 'model-42', signedIn: true });
      await screen.findByRole('heading', { name: 'No runs yet' });
      expect(runs).toEqual(['model-42']);
    });

    it('never requests run history for a signed-out visitor', async () => {
      const runs: string[] = [];
      serveModel(MODEL);
      serveFiles();
      serveRuns(runs);
      renderPage();
      await screen.findByRole('heading', { name: 'No files' });
      expect(runs).toEqual([]);
      expect(
        screen.queryByRole('heading', { level: 2, name: 'Run history' })
      ).not.toBeInTheDocument();
    });

    it('drops Run history and its nav link together when the session expires', async () => {
      serveModel(MODEL);
      serveFiles();
      server.use(
        http.get('/api/v1/models/{model_id}/runs', ({ response }) =>
          response(401).json(buildErrorResponse({ code: 'unauthenticated' }))
        )
      );
      renderPage({ signedIn: true });
      await pageTitle();
      await waitFor(() => {
        expect(
          screen.queryByRole('heading', { level: 2, name: 'Run history' })
        ).not.toBeInTheDocument();
        expect(
          within(nav()).queryByRole('link', { name: 'Run history' })
        ).not.toBeInTheDocument();
      });
      expect(
        screen.queryByRole('heading', { name: "Couldn't load run history" })
      ).not.toBeInTheDocument();
    });
  });

  describe('nav', () => {
    it('lists every section in the nav, in page order, for a signed-out visitor', async () => {
      serveModel(MODEL);
      serveFiles();
      renderPage();
      await pageTitle();
      expect(navLinks().map((link) => link.textContent)).toEqual([
        'Overview',
        ...SIGNED_OUT_SECTIONS,
      ]);
      expect(navLinks().map((link) => link.getAttribute('href'))).toEqual([
        '#overview',
        '#model-characterization',
        '#biology',
        '#explore-entry-points',
        '#inputs-outputs',
        '#execution',
        '#files',
        '#provenance',
      ]);
    });

    it('includes Run history in the nav for a signed-in user', async () => {
      serveModel(MODEL);
      serveFiles();
      serveRuns();
      renderPage({ signedIn: true });
      await pageTitle();
      expect(navLinks().map((link) => link.textContent)).toEqual([
        'Overview',
        ...SIGNED_IN_SECTIONS,
      ]);
      expect(
        within(nav()).getByRole('link', { name: 'Run history' })
      ).toHaveAttribute('href', '#run-history');
    });

    it("nests the model's I/O and Execution subsections under those sections in the nav", async () => {
      serveModel(
        buildModelDetail({
          id: 'model-1',
          io: {
            parameters: [
              {
                name: 'k_on',
                description: '',
                unit: '',
                biological_meaning: '',
              },
            ],
          },
          compute: COMPUTE_MODEL,
        })
      );
      serveFiles();
      renderPage();
      await pageTitle();
      expect(navLinks().map((link) => link.textContent)).toEqual([
        'Overview',
        'Model characterization',
        'Biology',
        'Explore entry points',
        'Inputs & outputs',
        'Parameters',
        'Execution',
        'Compute requirements',
        'Files',
        'Provenance',
      ]);
      expect(
        within(nav()).getByRole('link', { name: 'Parameters' })
      ).toHaveAttribute('href', '#parameters');
      expect(
        within(nav()).getByRole('link', { name: 'Compute requirements' })
      ).toHaveAttribute('href', '#compute-requirements');
    });

    it.each([
      ['Overview', 'overview'],
      ['Model characterization', 'model-characterization'],
      ['Biology', 'biology'],
      ['Explore entry points', 'explore-entry-points'],
      ['Inputs & outputs', 'inputs-outputs'],
      ['Execution', 'execution'],
      ['Files', 'files'],
      ['Run history', 'run-history'],
      ['Provenance', 'provenance'],
    ])('links %s to the rendered section it names', async (label, id) => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        rectTopFor(id)
      );
      serveModel(MODEL);
      serveFiles();
      serveRuns();
      renderPage({ signedIn: true });
      await pageTitle();
      await waitFor(() =>
        expect(
          within(nav()).getByRole('link', { name: label })
        ).toHaveAttribute('aria-current', 'location')
      );
    });

    it('re-opens a section that was collapsed in the page', async () => {
      serveModel(buildModelDetail({ id: 'model-1', compute: COMPUTE_MODEL }));
      serveFiles();
      const { user } = renderPage();
      await pageTitle();
      const toggle = () => screen.getByRole('button', { name: 'Execution' });
      await user.click(toggle());
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      await user.click(
        within(nav()).getByRole('link', { name: 'Compute requirements' })
      );
      expect(toggle()).toHaveAttribute('aria-expanded', 'true');
      expect(
        screen.getByRole('heading', { level: 3, name: 'Compute requirements' })
      ).toBeInTheDocument();
    });
  });

  describe('when the model fails to load', () => {
    it("shows 'Model not found' without a retry when the model 404s", async () => {
      serveModelFailure(404, { code: 'not_found', detail: 'Model not found' });
      renderPage();
      await screen.findByRole('heading', { name: 'Model not found' });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(
        screen.getByText(
          "This item doesn't exist, or you don't have access to it."
        )
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Try again' })
      ).not.toBeInTheDocument();
    });

    it('hides the nav rail', async () => {
      serveModelFailure(404);
      renderPage();
      await screen.findByRole('heading', { name: 'Model not found' });
      expect(
        screen.queryByRole('navigation', { name: 'On this page' })
      ).not.toBeInTheDocument();
      expect(screen.queryAllByRole('generic', { busy: true })).toHaveLength(0);
    });

    it('renders no header or sections', async () => {
      serveModelFailure(404);
      renderPage();
      await screen.findByRole('heading', { name: 'Model not found' });
      expect(
        screen.queryByRole('heading', { level: 1 })
      ).not.toBeInTheDocument();
      expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
    });

    it('shows "Couldn\'t load this model" with Try again for a non-404 failure', async () => {
      serveModelFailure(500);
      renderPage();
      await screen.findByRole('heading', { name: "Couldn't load this model" });
      expect(
        screen.getByText(
          'The service is temporarily unavailable. Please try again in a moment.'
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Try again' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Model not found' })
      ).not.toBeInTheDocument();
    });

    it('refetches on Try again and shows the model once it loads', async () => {
      const seen: string[] = [];
      server.use(
        http.get('/api/v1/models/{model_id}', ({ params, response }) => {
          seen.push(params.model_id);
          return response.untyped(errorResponse(500));
        })
      );
      serveFiles();
      const { user } = renderPage();
      await screen.findByRole('heading', { name: "Couldn't load this model" });
      serveModel(MODEL, seen);
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: 'HIV Latency Model',
        })
      ).toBeInTheDocument();
      expect(seen).toEqual(['model-1', 'model-1']);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('offers Back to top on the page', async () => {
    vi.stubGlobal('scrollY', 900);
    serveModel(MODEL);
    serveFiles();
    renderPage();
    await pageTitle();
    expect(
      screen.getByRole('button', { name: 'Back to top' })
    ).toBeInTheDocument();
  });
});
