import { screen, waitFor, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { buildResourceFile } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { FileTree } from '../file-tree';
import { buildFileTree } from '../tree';

const nodes = buildFileTree([
  buildResourceFile({
    path: 'docs/notes.txt',
    name: 'notes.txt',
    size_bytes: 2048,
  }),
  buildResourceFile({
    path: 'docs/guide/intro.md',
    name: 'intro.md',
    size_bytes: 512,
  }),
  buildResourceFile({
    path: 'figs/plot.png',
    name: 'plot.png',
    size_bytes: 1_500_000,
  }),
  buildResourceFile({
    path: 'weights.pkl',
    name: 'weights.pkl',
    size_bytes: 999,
  }),
]);

const BASE = 'http://localhost:3000/api/v1/resources/model-1/download';

function renderTree(
  expanded: string[] = [],
  props: { thumbnails?: boolean; nodes?: typeof nodes } = {}
) {
  const onToggle = vi.fn();
  const view = renderWithProviders(
    <FileTree
      resourceId="model-1"
      nodes={props.nodes ?? nodes}
      expanded={new Set(expanded)}
      onToggle={onToggle}
      thumbnails={props.thumbnails}
    />
  );
  return { ...view, onToggle };
}

function recordDownloads() {
  const requests: {
    resourceId: string;
    file: string | null;
    disposition: string | null;
  }[] = [];
  server.use(
    http.get(
      '/api/v1/resources/{resource_id}/download',
      ({ params, query, response }) => {
        requests.push({
          resourceId: params.resource_id,
          file: query.get('file'),
          disposition: query.get('disposition'),
        });
        return response.untyped(HttpResponse.text('Run with: python main.py'));
      }
    )
  );
  return requests;
}

describe('FileTree', () => {
  it('shows a collapsed directory without its contents', () => {
    renderTree();

    expect(screen.getByRole('button', { name: /^docs\b/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByText('notes.txt')).not.toBeInTheDocument();
  });

  it("shows each directory's file count and total size", () => {
    renderTree();

    const docs = within(screen.getByRole('button', { name: /^docs\b/ }));
    expect(docs.getByText('2 files')).toBeInTheDocument();
    expect(docs.getByText('2.6 KB')).toBeInTheDocument();
    const figs = within(screen.getByRole('button', { name: /^figs\b/ }));
    expect(figs.getByText('1 file')).toBeInTheDocument();
    expect(figs.getByText('1.5 MB')).toBeInTheDocument();
  });

  it("reports a directory's full path when clicked and leaves expansion to the caller", async () => {
    const { user, onToggle } = renderTree(['docs']);

    await user.click(screen.getByRole('button', { name: /^guide\b/ }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith('docs/guide');
    expect(screen.queryByText('intro.md')).not.toBeInTheDocument();
  });

  it("lists an expanded directory's contents in a nested list", () => {
    renderTree(['docs']);

    expect(screen.getByRole('button', { name: /^docs\b/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(
      screen.getByRole('button', { name: 'notes.txt' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^guide\b/ })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('list')).toHaveLength(2);
  });

  it('names a file row by its basename, with its size and the full path as tooltip', () => {
    renderTree(['docs']);

    expect(screen.getByRole('button', { name: 'notes.txt' })).toHaveAttribute(
      'title',
      'docs/notes.txt'
    );
    expect(screen.getByText('2.0 KB')).toBeInTheDocument();
  });

  it('links each file to its download', () => {
    renderTree(['docs']);

    const link = screen.getByRole('link', { name: 'Download docs/notes.txt' });
    expect(link).toHaveAttribute('href', `${BASE}?file=docs%2Fnotes.txt`);
    expect(link).toHaveAttribute('download');
  });

  it('offers download but no preview for a binary file', () => {
    renderTree();

    expect(screen.getByText('weights.pkl')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'weights.pkl' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Preview weights.pkl' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Download weights.pkl' })
    ).toBeInTheDocument();
  });

  describe('previews', () => {
    it('opens a preview of the chosen file from its Preview button', async () => {
      const requests = recordDownloads();
      const { user } = renderTree(['docs']);

      await user.click(
        screen.getByRole('button', { name: 'Preview docs/notes.txt' })
      );

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('notes.txt')).toBeInTheDocument();
      expect(
        await within(dialog).findByText('Run with: python main.py')
      ).toBeInTheDocument();
      expect(requests).toEqual([
        {
          resourceId: 'model-1',
          file: 'docs/notes.txt',
          disposition: 'inline',
        },
      ]);
    });

    it('opens a preview when the file name is clicked', async () => {
      const { user } = renderTree(['figs']);

      await user.click(screen.getByRole('button', { name: 'plot.png' }));

      const dialog = await screen.findByRole('dialog');
      expect(
        within(dialog).getByRole('img', { name: 'plot.png' })
      ).toHaveAttribute(
        'src',
        `${BASE}?file=figs%2Fplot.png&disposition=inline`
      );
    });

    it('shows the newly chosen file after a preview is closed and another opened', async () => {
      recordDownloads();
      const { user } = renderTree(['docs', 'figs']);
      await user.click(
        screen.getByRole('button', { name: 'Preview docs/notes.txt' })
      );
      await screen.findByText('Run with: python main.py');

      await user.keyboard('{Escape}');
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      );
      await user.click(
        screen.getByRole('button', { name: 'Preview figs/plot.png' })
      );

      const dialog = await screen.findByRole('dialog');
      expect(
        within(dialog).getByRole('img', { name: 'plot.png' })
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByText('Run with: python main.py')
      ).not.toBeInTheDocument();
    });
  });

  describe('thumbnails', () => {
    it('shows image files as thumbnails when asked', () => {
      renderTree(['docs', 'figs'], { thumbnails: true });

      const thumbnails = screen.getAllByRole('presentation');
      expect(thumbnails).toHaveLength(1);
      expect(thumbnails[0]).toHaveAttribute(
        'src',
        `${BASE}?file=figs%2Fplot.png&disposition=inline`
      );
    });

    it('shows no thumbnails by default', () => {
      renderTree(['figs']);

      expect(screen.queryByRole('presentation')).not.toBeInTheDocument();
    });
  });

  it("puts each row's controls in plain tab order", async () => {
    const { user } = renderTree([], {
      nodes: buildFileTree([
        buildResourceFile({
          path: 'notes.txt',
          name: 'notes.txt',
          size_bytes: 2048,
        }),
        buildResourceFile({
          path: 'weights.pkl',
          name: 'weights.pkl',
          size_bytes: 999,
        }),
      ]),
    });

    await user.tab();
    expect(screen.getByRole('button', { name: 'notes.txt' })).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'Preview notes.txt' })
    ).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole('link', { name: 'Download notes.txt' })
    ).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole('link', { name: 'Download weights.pkl' })
    ).toHaveFocus();
  });
});
