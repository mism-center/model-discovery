import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { deferred } from '~/test/deferred';
import {
  buildErrorResponse,
  buildEvidenceCard,
  buildToolMetadata,
  buildUser,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { EvidenceImportAction } from '../evidence-import-action';

const BIOMODELS = buildEvidenceCard({
  source: 'biomodels',
  metadata: buildToolMetadata({ identifier: 'BIOMD0000000663' }),
});

const importResponse = {
  model_id: 'model-9',
  registration_status: 'draft',
  source_identifier: 'BIOMD0000000663',
  files_extracted: 3,
  size_bytes: 1024,
  annotation_started: true,
};

function handleImport({ gate }: { gate?: Promise<void> } = {}) {
  const bodies: unknown[] = [];
  server.use(
    http.post('/api/v1/imports/biomodels', async ({ request, response }) => {
      bodies.push(await request.json());
      await gate;
      return response(201).json(importResponse);
    })
  );
  return { bodies };
}

function renderAction(
  card: ReturnType<typeof buildEvidenceCard>,
  options: { signedIn?: boolean; url?: string } = {}
) {
  const { signedIn = true, url = '/chat?c=c1' } = options;
  return renderWithProviders(
    <section aria-label="Record actions">
      <EvidenceImportAction card={card} />
    </section>,
    {
      url,
      path: '/chat',
      user: signedIn ? buildUser() : undefined,
      routes: [{ path: '/annotation-review', Component: () => null }],
    }
  );
}

describe('EvidenceImportAction', () => {
  it('links an already-imported record to its model instead of offering Import', () => {
    renderAction({ ...BIOMODELS, mism_model_id: 'model-9' });

    expect(
      screen.getByRole('link', { name: 'View in registry' })
    ).toHaveAttribute('href', '/models/model-9');
    expect(
      screen.queryByRole('button', { name: 'Import' })
    ).not.toBeInTheDocument();
  });

  it('links a registry model for a signed-out visitor too', () => {
    renderAction(
      buildEvidenceCard({ source: 'MISM_models', mism_model_id: 'model-1' }),
      { signedIn: false }
    );

    expect(
      screen.getByRole('link', { name: 'View in registry' })
    ).toHaveAttribute('href', '/models/model-1');
    expect(
      screen.queryByRole('link', { name: 'Sign in to import' })
    ).not.toBeInTheDocument();
  });

  it.each([
    [
      'a ToolDB record',
      buildEvidenceCard({
        source: 'tooldb',
        metadata: buildToolMetadata({ identifier: 'biotools:abc' }),
      }),
    ],
    [
      'a BioModels record without an identifier',
      buildEvidenceCard({ source: 'biomodels' }),
    ],
  ])(
    "offers nothing for records the BioModels importer can't take: %s",
    (_, card) => {
      renderAction(card);

      expect(
        screen.getByRole('region', { name: 'Record actions' })
      ).toBeEmptyDOMElement();
    }
  );

  it('asks a signed-out visitor to sign in and return to this page', () => {
    renderAction(BIOMODELS, { signedIn: false, url: '/chat?c=c1' });

    expect(
      screen.getByRole('link', { name: 'Sign in to import' })
    ).toHaveAttribute(
      'href',
      '/api/auth/login?return_to_key=chat&return_to_query=c%3Dc1'
    );
    expect(
      screen.queryByRole('button', { name: 'Import' })
    ).not.toBeInTheDocument();
  });

  it('imports the BioModels record and opens it for annotation review', async () => {
    const { bodies } = handleImport();
    const { user, location } = renderAction(BIOMODELS);

    await user.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() =>
      expect(bodies).toEqual([{ model_id: 'BIOMD0000000663' }])
    );
    await waitFor(() => {
      expect(location().pathname).toBe('/annotation-review');
      expect(location().search).toBe('?id=model-9');
    });
  });

  it('shows Importing… and disables the button while the import runs', async () => {
    const gate = deferred();
    handleImport({ gate: gate.promise });
    const { user, location } = renderAction(BIOMODELS);

    await user.click(screen.getByRole('button', { name: 'Import' }));

    expect(
      await screen.findByRole('button', { name: 'Importing…' })
    ).toBeDisabled();

    gate.resolve();
    await waitFor(() => expect(location().pathname).toBe('/annotation-review'));
  });

  it('shows why an import failed and lets the user try again', async () => {
    server.use(
      http.post('/api/v1/imports/biomodels', ({ response }) =>
        response(401).json(
          buildErrorResponse({
            code: 'unauthenticated',
            detail: 'Authentication is required.',
          })
        )
      )
    );
    const { user, location } = renderAction(BIOMODELS);

    await user.click(screen.getByRole('button', { name: 'Import' }));

    expect(
      await screen.findByText('Authentication is required.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled();
    expect(location().pathname).toBe('/chat');
  });
});
