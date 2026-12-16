import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { deferred } from '~/test/deferred';
import {
  buildResourceFile,
  buildResourceFilesResponse,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { FilesSection } from '../files-section';

type FileItem = components['schemas']['ResourceFileItem'];

const ZIP = 'Download all (zip)';

function serveFiles(files: FileItem[]) {
  const requested: string[] = [];
  server.use(
    http.get(
      '/api/v1/resources/{resource_id}/files',
      ({ params, response }) => {
        requested.push(params.resource_id);
        return response(200).json(
          buildResourceFilesResponse(files, { resource_id: 'model-7' })
        );
      }
    )
  );
  return requested;
}

function holdFiles(files: FileItem[]) {
  const gate = deferred();
  server.use(
    http.get('/api/v1/resources/{resource_id}/files', async ({ response }) => {
      await gate.promise;
      return response(200).json(
        buildResourceFilesResponse(files, { resource_id: 'model-7' })
      );
    })
  );
  return gate.resolve;
}

function failFiles() {
  server.use(
    http.get('/api/v1/resources/{resource_id}/files', ({ response }) =>
      response.untyped(errorResponse(500))
    )
  );
}

function renderSection() {
  return renderWithProviders(<FilesSection modelId="model-7" />);
}

const NESTED_FILES = () => [
  buildResourceFile({ path: 'data/a.csv', name: 'a.csv' }),
  buildResourceFile({ path: 'data/nested/b.csv', name: 'b.csv' }),
  buildResourceFile({ path: 'README.md' }),
];

const FOLDER = { name: /^data\b/ };

describe('FilesSection', () => {
  it('requests the file listing for its model', async () => {
    const requested = serveFiles([buildResourceFile()]);

    renderSection();

    await waitFor(() => expect(requested).toEqual(['model-7']));
  });

  it("labels the section 'Files' with its description while loading", () => {
    const release = holdFiles([buildResourceFile()]);

    renderSection();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Files' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Artifacts stored with this model.')
    ).toBeInTheDocument();
    release();
  });

  it('shows neither the empty state, an error nor the download link while loading', async () => {
    const release = holdFiles([buildResourceFile()]);

    renderSection();

    expect(
      screen.queryByRole('heading', { name: 'No files' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: ZIP })).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole('link', { name: ZIP })).toBeInTheDocument();
  });

  it("shows 'No files' when nothing is stored", async () => {
    serveFiles([]);

    renderSection();

    expect(
      await screen.findByRole('heading', { name: 'No files' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Nothing has been stored with this model yet.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: ZIP })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Expand all' })
    ).not.toBeInTheDocument();
  });

  it('offers the whole directory as a zip download', async () => {
    serveFiles([buildResourceFile({ path: 'README.md' })]);

    renderSection();

    const link = await screen.findByRole('link', { name: ZIP });
    expect(link).toHaveAttribute(
      'href',
      'http://localhost:3000/api/v1/resources/model-7/download'
    );
    expect(link).toHaveAttribute('download');
  });

  it('lists the files with download links for this model', async () => {
    serveFiles([buildResourceFile({ path: 'README.md' })]);

    renderSection();

    expect(
      await screen.findByRole('link', { name: 'Download README.md' })
    ).toHaveAttribute(
      'href',
      'http://localhost:3000/api/v1/resources/model-7/download?file=README.md'
    );
  });

  describe('folders', () => {
    it('starts with folders closed', async () => {
      serveFiles([
        buildResourceFile({ path: 'data/a.csv', name: 'a.csv' }),
        buildResourceFile({ path: 'README.md' }),
      ]);

      renderSection();

      expect(await screen.findByRole('button', FOLDER)).toHaveAttribute(
        'aria-expanded',
        'false'
      );
      expect(
        screen.queryByRole('link', { name: 'Download data/a.csv' })
      ).not.toBeInTheDocument();
    });

    it('Expand all opens every folder and becomes Collapse all, which closes them again', async () => {
      serveFiles(NESTED_FILES());
      const { user } = renderSection();

      await user.click(
        await screen.findByRole('button', { name: 'Expand all' })
      );

      expect(
        screen.getByRole('link', { name: 'Download data/a.csv' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Download data/nested/b.csv' })
      ).toBeInTheDocument();
      expect(screen.getByRole('button', FOLDER)).toHaveAttribute(
        'aria-expanded',
        'true'
      );
      expect(screen.getByRole('button', { name: /^nested\b/ })).toHaveAttribute(
        'aria-expanded',
        'true'
      );
      expect(
        screen.getByRole('button', { name: 'Collapse all' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Expand all' })
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Collapse all' }));

      expect(
        screen.queryByRole('link', { name: 'Download data/a.csv' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Download data/nested/b.csv' })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Expand all' })
      ).toBeInTheDocument();
    });

    it('offers no Expand all when there are no folders', async () => {
      serveFiles([
        buildResourceFile({ path: 'README.md' }),
        buildResourceFile({ path: 'notes.txt', name: 'notes.txt' }),
      ]);

      renderSection();

      await screen.findByRole('link', { name: ZIP });
      expect(
        screen.queryByRole('button', { name: 'Expand all' })
      ).not.toBeInTheDocument();
    });
  });

  describe('when the listing fails', () => {
    it('shows "Couldn\'t load files" with Try again', async () => {
      failFiles();

      renderSection();

      expect(
        await screen.findByRole('heading', { name: "Couldn't load files" })
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The service is temporarily unavailable. Please try again in a moment.'
      );
      expect(
        screen.getByRole('button', { name: 'Try again' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'No files' })
      ).not.toBeInTheDocument();
    });

    it('Try again refetches and shows the files', async () => {
      failFiles();
      const { user } = renderSection();
      await screen.findByRole('heading', { name: "Couldn't load files" });
      serveFiles([buildResourceFile({ path: 'README.md' })]);

      await user.click(screen.getByRole('button', { name: 'Try again' }));

      expect(
        await screen.findByRole('link', { name: ZIP })
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});
