import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  buildResourceFile,
  buildResourceFilesResponse,
  buildResourceSummary,
} from '~/test/factories';
import { deferred } from '~/test/deferred';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { RunOutputFiles } from '../run-output-files';

type Files = ReturnType<typeof buildResourceFile>[];

function serveFiles(filesById: Record<string, Files | 'error'> = {}) {
  const ids: string[] = [];
  server.use(
    http.get(
      '/api/v1/resources/{resource_id}/files',
      ({ params, response }) => {
        ids.push(params.resource_id);
        const files = filesById[params.resource_id] ?? [];
        if (files === 'error') return response.untyped(errorResponse(500));
        return response(200).json(
          buildResourceFilesResponse(files, { resource_id: params.resource_id })
        );
      }
    )
  );
  return ids;
}

const ZIP = { name: 'Download zip' };
const OUT_1 = buildResourceSummary({ id: 'out-1', name: 'simulation-output' });
const OUT_2 = buildResourceSummary({ id: 'out-2', name: 'plots' });
const resultCsv = () => [
  buildResourceFile({ path: 'data/result.csv', name: 'result.csv' }),
];

describe('RunOutputFiles', () => {
  it('says a run produced no outputs and fetches nothing', async () => {
    const ids = serveFiles();
    renderWithProviders(<RunOutputFiles outputs={[]} />);

    expect(screen.getByText('Outputs')).toBeInTheDocument();
    expect(
      screen.getByText('This run produced no outputs.')
    ).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(ids).toEqual([]);
  });

  it("lists every output by name and fetches each one's files", async () => {
    const ids = serveFiles();
    renderWithProviders(<RunOutputFiles outputs={[OUT_1, OUT_2]} />);

    expect(screen.getByText('simulation-output')).toBeInTheDocument();
    expect(screen.getByText('plots')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByText('No files.')).toHaveLength(2)
    );
    expect(ids).toHaveLength(2);
    expect(ids).toEqual(expect.arrayContaining(['out-1', 'out-2']));
  });

  it('shows loading, without a download link, until the listing arrives', async () => {
    const gate = deferred();
    server.use(
      http.get(
        '/api/v1/resources/{resource_id}/files',
        async ({ response }) => {
          await gate.promise;
          return response(200).json(buildResourceFilesResponse());
        }
      )
    );
    renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    expect(screen.getByText('Loading files…')).toBeInTheDocument();
    expect(screen.queryByRole('link', ZIP)).not.toBeInTheDocument();
    gate.resolve();
    await screen.findByText('No files.');
  });

  it('opens every directory of an output by default', async () => {
    serveFiles({ 'out-1': resultCsv() });
    renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    expect(
      await screen.findByRole('button', { name: 'result.csv' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^data\b/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('offers the whole output as a zip once its files are listed', async () => {
    serveFiles({ 'out-1': resultCsv() });
    renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    await screen.findByRole('button', { name: 'result.csv' });
    const link = screen.getByRole('link', ZIP);
    expect(link).toHaveAttribute(
      'href',
      'http://localhost:3000/api/v1/resources/out-1/download'
    );
    expect(link).toHaveAttribute('download');
  });

  it('collapses a directory when its row is clicked', async () => {
    serveFiles({ 'out-1': resultCsv() });
    const { user } = renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    await screen.findByRole('button', { name: 'result.csv' });
    const directory = screen.getByRole('button', { name: /^data\b/ });
    await user.click(directory);

    expect(directory).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('button', { name: 'result.csv' })
    ).not.toBeInTheDocument();
  });

  it('shows image files as thumbnails of that output', async () => {
    serveFiles({
      'out-1': [buildResourceFile({ path: 'plots/fig.png', name: 'fig.png' })],
    });
    renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    await screen.findByRole('button', { name: 'fig.png' });
    const thumbnails = screen.getAllByRole('presentation');
    expect(thumbnails).toHaveLength(1);
    expect(thumbnails[0]).toHaveAttribute(
      'src',
      'http://localhost:3000/api/v1/resources/out-1/download?file=plots%2Ffig.png&disposition=inline'
    );
  });

  it("shows neither the empty nor the failure message once an output's files are listed", async () => {
    serveFiles({ 'out-1': resultCsv() });
    renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    await screen.findByRole('button', { name: 'result.csv' });
    expect(screen.queryByText('No files.')).not.toBeInTheDocument();
    expect(screen.queryByText('Failed to load files.')).not.toBeInTheDocument();
  });

  it('says an output has no files, without a download link', async () => {
    serveFiles({ 'out-1': [] });
    renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    expect(await screen.findByText('No files.')).toBeInTheDocument();
    expect(screen.queryByRole('link', ZIP)).not.toBeInTheDocument();
  });

  it("says when an output's files failed to load, without a download link", async () => {
    serveFiles({ 'out-1': 'error' });
    renderWithProviders(<RunOutputFiles outputs={[OUT_1]} />);

    expect(
      await screen.findByText('Failed to load files.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', ZIP)).not.toBeInTheDocument();
    expect(screen.queryByText('No files.')).not.toBeInTheDocument();
  });

  it("keeps one output's failure from affecting the others", async () => {
    serveFiles({
      'out-1': [buildResourceFile({ path: 'result.csv', name: 'result.csv' })],
      'out-2': 'error',
    });
    renderWithProviders(<RunOutputFiles outputs={[OUT_1, OUT_2]} />);

    await screen.findByRole('button', { name: 'result.csv' });
    expect(await screen.findAllByText('Failed to load files.')).toHaveLength(1);
    const links = screen.getAllByRole('link', ZIP);
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute(
      'href',
      'http://localhost:3000/api/v1/resources/out-1/download'
    );
  });
});
