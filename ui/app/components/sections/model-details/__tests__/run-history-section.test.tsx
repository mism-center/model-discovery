import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { deferred } from '~/test/deferred';
import {
  buildModelRun,
  buildModelRunsResponse,
  buildResourceSummary,
  buildRun,
  buildUser,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { RunHistorySection } from '../run-history-section';

type ModelRun = components['schemas']['ModelRunDetailItem'];

const MODEL = buildResourceSummary({ id: 'model-7', name: 'Grafted Model' });

function runOf(id: string) {
  return buildModelRun({ run: buildRun({ id }) });
}

function serveRuns(runs: ModelRun[]) {
  const calls: Array<{ modelId: string; search: string }> = [];
  server.use(
    http.get(
      '/api/v1/models/{model_id}/runs',
      ({ params, request, response }) => {
        calls.push({
          modelId: params.model_id,
          search: new URL(request.url).search,
        });
        return response(200).json(
          buildModelRunsResponse(runs, { model: MODEL })
        );
      }
    )
  );
  return calls;
}

function failRuns() {
  server.use(
    http.get('/api/v1/models/{model_id}/runs', ({ response }) =>
      response.untyped(errorResponse(500))
    )
  );
}

function renderSection() {
  return renderWithProviders(<RunHistorySection modelId="model-7" />, {
    user: buildUser(),
  });
}

describe('RunHistorySection', () => {
  it("requests the caller's runs of this model with no status filter", async () => {
    const calls = serveRuns([]);

    renderSection();

    await waitFor(() =>
      expect(calls).toEqual([{ modelId: 'model-7', search: '' }])
    );
  });

  it("labels the section 'Run history' with its description", async () => {
    serveRuns([]);

    renderSection();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Run history' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Runs you have launched for this model, and their outputs.'
      )
    ).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'No runs yet' });
  });

  it('shows neither the empty state nor an error while loading', async () => {
    const gate = deferred();
    server.use(
      http.get('/api/v1/models/{model_id}/runs', async ({ response }) => {
        await gate.promise;
        return response(200).json(
          buildModelRunsResponse([runOf('run-1')], { model: MODEL })
        );
      })
    );

    renderSection();

    expect(
      screen.queryByRole('heading', { name: 'No runs yet' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    gate.resolve();
    expect(
      await screen.findByRole('heading', { level: 3, name: 'run-1' })
    ).toBeInTheDocument();
  });

  it("shows 'No runs yet' when the user has not run the model", async () => {
    serveRuns([]);

    renderSection();

    expect(
      await screen.findByRole('heading', { name: 'No runs yet' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Launch this model to see your runs here.')
    ).toBeInTheDocument();
  });

  it('lists one row per run in the order returned, headed by run id rather than model name', async () => {
    serveRuns([runOf('run-2'), runOf('run-1')]);

    renderSection();

    const headings = await screen.findAllByRole('heading', { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual(['run-2', 'run-1']);
    expect(screen.queryByText('Grafted Model')).not.toBeInTheDocument();
  });

  it("gives each row the response's model, so Rerun opens for this model", async () => {
    serveRuns([runOf('run-1')]);
    const { user } = renderSection();

    await user.click(await screen.findByRole('button', { name: /^run-1\b/ }));
    await user.click(screen.getByRole('button', { name: 'Rerun' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Grafted Model'
    );
  });

  describe('when the request fails', () => {
    it('shows "Couldn\'t load run history" with Try again', async () => {
      failRuns();

      renderSection();

      expect(
        await screen.findByRole('heading', {
          name: "Couldn't load run history",
        })
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The service is temporarily unavailable. Please try again in a moment.'
      );
      expect(
        screen.getByRole('button', { name: 'Try again' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'No runs yet' })
      ).not.toBeInTheDocument();
    });

    it('Try again refetches and shows the runs', async () => {
      failRuns();
      const { user } = renderSection();
      await screen.findByRole('heading', { name: "Couldn't load run history" });
      serveRuns([runOf('run-1')]);

      await user.click(screen.getByRole('button', { name: 'Try again' }));

      expect(
        await screen.findByRole('heading', { level: 3, name: 'run-1' })
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});
