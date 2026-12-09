import { onlineManager } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { TEXT_PREVIEW_MAX_BYTES } from '~/api';
import { deferred } from '~/test/deferred';
import { buildResourceFile } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { FilePreviewModal } from '../file-preview-modal';

const BASE = 'http://localhost:3000/api/v1/resources/out-1/download';
const LAZY = { timeout: 5000 };
const CLIPPED =
  'Showing the beginning of this file. Download it to see everything.';

interface DownloadRequest {
  resourceId: string;
  file: string | null;
  disposition: string | null;
}

function serveText(content: string) {
  const requests: DownloadRequest[] = [];
  server.use(
    http.get(
      '/api/v1/resources/{resource_id}/download',
      ({ params, query, response }) => {
        requests.push({
          resourceId: params.resource_id,
          file: query.get('file'),
          disposition: query.get('disposition'),
        });
        return response.untyped(HttpResponse.text(content));
      }
    )
  );
  return requests;
}

function failDownload(status: number, detail = 'File not found') {
  server.use(
    http.get('/api/v1/resources/{resource_id}/download', ({ response }) =>
      response.untyped(errorResponse(status, { code: 'not_found', detail }))
    )
  );
}

type FileOverrides = Parameters<typeof buildResourceFile>[0];

function renderPreview(
  fileOverrides: FileOverrides = {},
  props: { isOpen?: boolean } = {}
) {
  const onClose = vi.fn();
  const view = renderWithProviders(
    <FilePreviewModal
      isOpen={props.isOpen ?? true}
      onClose={onClose}
      resourceId="out-1"
      file={buildResourceFile({
        path: 'outputs/notes.txt',
        name: 'notes.txt',
        size_bytes: 2048,
        ...fileOverrides,
      })}
    />
  );
  return { ...view, onClose };
}

const named = (path: string, overrides: FileOverrides = {}) => ({
  path,
  name: path.slice(path.lastIndexOf('/') + 1),
  ...overrides,
});

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 0)));

const pythonLines = (count: number, trailing = '') =>
  Array.from({ length: count }, (_, i) => `# line ${i + 1}`).join('\n') +
  trailing;

describe('FilePreviewModal frame', () => {
  it('heads the preview with the file name, its full path as tooltip, and its size', async () => {
    serveText('x');
    renderPreview();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('notes.txt')).toHaveAttribute(
      'title',
      'outputs/notes.txt'
    );
    expect(within(dialog).getByText('2.0 KB')).toBeInTheDocument();
  });

  it('offers the file as a download, not the inline preview variant', async () => {
    serveText('x');
    renderPreview();

    const link = await screen.findByRole('button', { name: 'Download' });
    expect(link).toHaveAttribute('href', `${BASE}?file=outputs%2Fnotes.txt`);
    expect(link).toHaveAttribute('download');
  });

  it('both close controls ask the caller to close', async () => {
    serveText('x');
    const { user, onClose } = renderPreview();

    await screen.findByRole('dialog');
    for (const button of screen.getAllByRole('button', { name: 'Close' })) {
      await user.click(button);
    }

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('fetches nothing and shows nothing while closed', async () => {
    const requests = serveText('x');
    renderPreview({}, { isOpen: false });
    await settle();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(requests).toEqual([]);
  });
});

describe('FilePreviewModal text', () => {
  it("shows a text file's content, fetched from its inline variant", async () => {
    const requests = serveText('Run with: python main.py');
    renderPreview();

    expect(
      await screen.findByText('Run with: python main.py')
    ).toBeInTheDocument();
    expect(requests).toEqual([
      { resourceId: 'out-1', file: 'outputs/notes.txt', disposition: 'inline' },
    ]);
  });

  it('shows loading while the file is fetched', async () => {
    const gate = deferred();
    server.use(
      http.get(
        '/api/v1/resources/{resource_id}/download',
        async ({ response }) => {
          await gate.promise;
          return response.untyped(HttpResponse.text('done'));
        }
      )
    );
    renderPreview();

    expect(await screen.findByText('Loading preview…')).toBeInTheDocument();
    gate.resolve();
    await screen.findByText('done');
  });

  it('declines to fetch a text file above the size limit', async () => {
    const requests = serveText('x');
    renderPreview({ size_bytes: TEXT_PREVIEW_MAX_BYTES + 1 });

    expect(
      await screen.findByRole('heading', { name: 'Too large to preview' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Download this file to view its contents.')
    ).toBeInTheDocument();
    await settle();
    expect(requests).toEqual([]);
  });

  it('previews a text file exactly at the size limit', async () => {
    serveText('ok');
    renderPreview({ size_bytes: TEXT_PREVIEW_MAX_BYTES });

    expect(await screen.findByText('ok')).toBeInTheDocument();
  });
});

describe('FilePreviewModal images and binaries', () => {
  it('shows an image from its inline URL without fetching it as text', async () => {
    const requests = serveText('x');
    renderPreview(named('figs/plot.png'));

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('img', { name: 'plot.png' })
    ).toHaveAttribute('src', `${BASE}?file=figs%2Fplot.png&disposition=inline`);
    await settle();
    expect(requests).toEqual([]);
  });

  it('still shows an image that exceeds the text size limit', async () => {
    serveText('x');
    renderPreview(
      named('figs/plot.png', { size_bytes: TEXT_PREVIEW_MAX_BYTES + 1 })
    );

    expect(
      await screen.findByRole('img', { name: 'plot.png' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Too large to preview')).not.toBeInTheDocument();
  });

  it("says a binary format can't be previewed, fetches nothing, and still offers download", async () => {
    const requests = serveText('x');
    renderPreview(named('weights.pkl'));

    expect(
      await screen.findByRole('heading', { name: 'No preview available' })
    ).toBeInTheDocument();
    expect(
      screen.getByText("This file's format can't be displayed in the browser.")
    ).toBeInTheDocument();
    await settle();
    expect(requests).toEqual([]);
    expect(
      screen.getByRole('button', { name: 'Download' })
    ).toBeInTheDocument();
  });

  it('gives the format, not the size, as the reason for a large binary file', async () => {
    serveText('x');
    renderPreview(named('archive.zip', { size_bytes: 5_000_000 }));

    expect(
      await screen.findByRole('heading', { name: 'No preview available' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Too large to preview')).not.toBeInTheDocument();
  });

  it('treats fetched content containing NUL bytes as binary', async () => {
    serveText('PK\u0003\u0004\u0000\u0000payload');
    renderPreview(named('results.dat'));

    expect(
      await screen.findByRole('heading', { name: 'No preview available' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/payload/)).not.toBeInTheDocument();
  });

  it('treats content with more than 2% replacement characters as binary', async () => {
    serveText('a'.repeat(97) + '\uFFFD'.repeat(3));
    renderPreview();

    expect(
      await screen.findByRole('heading', { name: 'No preview available' })
    ).toBeInTheDocument();
  });

  it('still shows text with a stray mis-encoded character', async () => {
    const content = 'a'.repeat(98) + '\uFFFD\uFFFD';
    serveText(content);
    renderPreview();

    expect(await screen.findByText(content)).toBeInTheDocument();
  });
});

describe('FilePreviewModal failures', () => {
  it('reports a failed fetch with a retry', async () => {
    failDownload(404);
    renderPreview();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load this file");
    expect(
      within(alert).getByRole('button', { name: 'Try again' })
    ).toBeInTheDocument();
  });

  it('Try again refetches and shows the file', async () => {
    let count = 0;
    server.use(
      http.get('/api/v1/resources/{resource_id}/download', ({ response }) => {
        count += 1;
        return count === 1
          ? response.untyped(errorResponse(500))
          : response.untyped(HttpResponse.text('recovered'));
      })
    );
    const { user } = renderPreview();

    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('recovered')).toBeInTheDocument();
    expect(count).toBe(2);
  });

  it("says the file couldn't be loaded while offline, then shows it once back online", async () => {
    onlineManager.setOnline(false);
    serveText('Run with: python main.py');
    renderPreview();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load this file"
    );
    act(() => onlineManager.setOnline(true));
    expect(
      await screen.findByText('Run with: python main.py')
    ).toBeInTheDocument();
  });
});

describe('FilePreviewModal tables', () => {
  it('renders a CSV with its first row as column headers', async () => {
    serveText('time,value\n0,1\n1,2');
    renderPreview(named('results.csv'));

    expect(
      await screen.findByRole('columnheader', { name: 'time' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'value' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByRole('cell', { name: '0' })).toBeInTheDocument();
    expect(screen.getAllByRole('cell', { name: '1' })).toHaveLength(2);
    expect(screen.getByRole('cell', { name: '2' })).toBeInTheDocument();
  });

  it('splits a TSV on tabs only', async () => {
    serveText('species,strain\tcount\nE. coli,K-12\t42');
    renderPreview(named('counts.tsv'));

    expect(
      await screen.findByRole('columnheader', { name: 'species,strain' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'count' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('cell', { name: 'E. coli,K-12' })
    ).toBeInTheDocument();
  });

  it("detects a CSV's delimiter", async () => {
    serveText('a;b\n1;2');
    renderPreview(named('results.csv'));

    expect(
      await screen.findByRole('columnheader', { name: 'a' })
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'b' })).toBeInTheDocument();
  });

  it('skips blank lines in a CSV', async () => {
    serveText('a,b\n\n1,2\n\n');
    renderPreview(named('results.csv'));

    await screen.findByRole('columnheader', { name: 'a' });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.queryByText(/Showing first/)).not.toBeInTheDocument();
  });

  it('says a CSV with no content is empty', async () => {
    serveText('\n \n');
    renderPreview(named('results.csv'));

    expect(await screen.findByText('This file is empty.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says a zero-byte CSV is empty rather than unpreviewable', async () => {
    serveText('');
    renderPreview(named('results.csv'));

    expect(await screen.findByText('This file is empty.')).toBeInTheDocument();
  });

  it('keeps a row whose first cell is empty', async () => {
    serveText('a,b\n,2');
    renderPreview(named('results.csv'));

    await screen.findByRole('columnheader', { name: 'a' });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByRole('cell', { name: '2' })).toBeInTheDocument();
  });

  it('shows only the first 500 rows of a longer sheet, and says so', async () => {
    serveText(
      ['n', ...Array.from({ length: 501 }, (_, i) => String(i + 1))].join('\n')
    );
    renderPreview(named('results.csv'));

    expect(
      await screen.findByText(
        'Showing first 500 rows. Download the file to see everything.'
      )
    ).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(501);
  });

  it('shows a 500-row sheet with trailing blank lines in full, without the note', async () => {
    serveText(
      ['n', ...Array.from({ length: 500 }, (_, i) => String(i + 1))].join(
        '\n'
      ) + '\n\n  \n'
    );
    renderPreview(named('results.csv'));

    await screen.findByRole('columnheader', { name: 'n' });
    expect(screen.getAllByRole('row')).toHaveLength(501);
    expect(screen.queryByText(/Showing first/)).not.toBeInTheDocument();
  });

  it('shows a 500-row sheet with Windows line endings and trailing whitespace in full, without the note', async () => {
    serveText(
      ['n', ...Array.from({ length: 500 }, (_, i) => String(i + 1))].join(
        '\r\n'
      ) + '\r\n\r\n\r\n \t\r\n'
    );
    renderPreview(named('results.csv'));

    await screen.findByRole('columnheader', { name: 'n' });
    expect(screen.getAllByRole('row')).toHaveLength(501);
    expect(screen.queryByText(/Showing first/)).not.toBeInTheDocument();
  });

  it('still notes truncation when blank lines use up the row budget', async () => {
    serveText(
      'n\n' + Array.from({ length: 600 }, (_, i) => `${i + 1}\n\n`).join('')
    );
    renderPreview(named('results.csv'));

    const note = await screen.findByText(/^Showing first \d+ rows\./);
    const shown = Number(
      /^Showing first (\d+) rows\./.exec(note.textContent)?.[1]
    );
    expect(shown).toBe(screen.getAllByRole('row').length - 1);
    expect(shown).toBeLessThan(500);
  });

  it('shows the table of the file it is given, including one it loaded before', async () => {
    server.use(
      http.get(
        '/api/v1/resources/{resource_id}/download',
        ({ query, response }) =>
          response.untyped(
            HttpResponse.text(
              query.get('file') === 'a.csv' ? 'alpha\n1' : 'beta\n2'
            )
          )
      )
    );
    const previewOf = (path: string) => (
      <FilePreviewModal
        isOpen
        onClose={vi.fn()}
        resourceId="out-1"
        file={buildResourceFile(named(path))}
      />
    );
    const { rerender } = renderWithProviders(previewOf('a.csv'));

    await screen.findByRole('columnheader', { name: 'alpha' });
    rerender(previewOf('b.csv'));
    await screen.findByRole('columnheader', { name: 'beta' });
    rerender(previewOf('a.csv'));

    expect(
      await screen.findByRole('columnheader', { name: 'alpha' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: 'beta' })
    ).not.toBeInTheDocument();
  });
});

describe('FilePreviewModal rich renderers', () => {
  it('renders a Markdown file as formatted text', async () => {
    serveText('# Results\n\nAll runs converged.');
    renderPreview(named('README.md'));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Results' }, LAZY)
    ).toBeInTheDocument();
  });

  it('shows a short source file in full, without a truncation note', async () => {
    serveText('import os\nx = "sentinel-value"');
    renderPreview(named('run.py'));

    expect(
      await screen.findByText(/sentinel-value/, {}, LAZY)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Showing the beginning of this file/)
    ).not.toBeInTheDocument();
  });

  it('clips a long source file to its first 500 lines and says so', async () => {
    serveText(pythonLines(600));
    renderPreview(named('run.py'));

    expect(await screen.findByText(CLIPPED, {}, LAZY)).toBeInTheDocument();
    expect(screen.getByText(/# line 500$/)).toBeInTheDocument();
    expect(screen.queryByText(/# line 501\b/)).not.toBeInTheDocument();
  });

  it('clips a minified file by length even on one line', async () => {
    serveText('function f(n){return n*2}'.repeat(2000));
    renderPreview(named('bundle.min.js'));

    expect(await screen.findByText(CLIPPED, {}, LAZY)).toBeInTheDocument();
  });
});
