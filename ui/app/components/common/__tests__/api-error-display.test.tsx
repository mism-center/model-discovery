import { screen, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { ApiError, getModel } from '~/api';
import { buildErrorResponse } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { ApiErrorDisplay } from '../api-error-display';

const NETWORK =
  "We couldn't reach the server. Check your connection and try again.";
const UNAVAILABLE =
  'The service is temporarily unavailable. Please try again in a moment.';
const SIGN_IN = 'You may need to sign in to see this content.';
const FORBIDDEN = "You don't have permission to do this.";
const NOT_FOUND = "This item doesn't exist, or you don't have access to it.";
const GENERIC = 'An unexpected error occurred while loading this content.';

const alert = () => within(screen.getByRole('alert'));

const notFound = () =>
  new ApiError({ status: 404, message: 'Model model-9 not found' });

const detailedError = () =>
  new ApiError({
    status: 404,
    code: 'model_not_found',
    message: 'Model model-9 not found',
    url: 'http://localhost:3000/api/v1/models/model-9',
    body: buildErrorResponse({
      code: 'model_not_found',
      detail: 'Model model-9 not found',
    }),
  });

describe('ApiErrorDisplay', () => {
  it('announces the failure in an alert under the default title', () => {
    renderWithProviders(<ApiErrorDisplay error={notFound()} />);

    expect(
      alert().getByRole('heading', { level: 3, name: 'Something went wrong' })
    ).toBeInTheDocument();
  });

  it('uses the title it is given', () => {
    renderWithProviders(
      <ApiErrorDisplay error={notFound()} title="Couldn't load files" />
    );

    expect(
      screen.getByRole('heading', { level: 3, name: "Couldn't load files" })
    ).toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('shows the service-unavailable copy for a 500 and hides the server message', () => {
    renderWithProviders(
      <ApiErrorDisplay
        error={
          new ApiError({
            status: 500,
            message: 'Database connection pool exhausted',
          })
        }
      />
    );

    expect(alert().getByText(UNAVAILABLE)).toBeInTheDocument();
    expect(
      screen.queryByText('Database connection pool exhausted')
    ).not.toBeInTheDocument();
  });

  it('tells a 401 caller they may need to sign in', () => {
    renderWithProviders(
      <ApiErrorDisplay
        error={new ApiError({ status: 401, message: 'Not authenticated' })}
      />
    );

    expect(alert().getByText(SIGN_IN)).toBeInTheDocument();
    expect(screen.queryByText('Not authenticated')).not.toBeInTheDocument();
  });

  it('tells a 403 caller they lack permission rather than to sign in', () => {
    renderWithProviders(
      <ApiErrorDisplay
        error={
          new ApiError({
            status: 403,
            message: 'User lacks the upload_reviewer capability',
          })
        }
      />
    );

    expect(alert().getByText(FORBIDDEN)).toBeInTheDocument();
    expect(screen.queryByText(SIGN_IN)).not.toBeInTheDocument();
    expect(
      screen.queryByText('User lacks the upload_reviewer capability')
    ).not.toBeInTheDocument();
  });

  it('shows the not-found copy for a 404', () => {
    renderWithProviders(<ApiErrorDisplay error={notFound()} />);

    expect(alert().getByText(NOT_FOUND)).toBeInTheDocument();
    expect(
      screen.queryByText('Model model-9 not found')
    ).not.toBeInTheDocument();
  });

  it("shows another 4xx's server message verbatim", () => {
    renderWithProviders(
      <ApiErrorDisplay
        error={
          new ApiError({
            status: 409,
            message: 'A review is already pending for this model.',
          })
        }
      />
    );

    expect(
      alert().getByText('A review is already pending for this model.')
    ).toBeInTheDocument();
    expect(screen.queryByText(GENERIC)).not.toBeInTheDocument();
  });

  it('shows the connection copy for an ApiError with status 0', () => {
    renderWithProviders(
      <ApiErrorDisplay
        error={new ApiError({ status: 0, message: 'Failed to fetch' })}
      />
    );

    expect(alert().getByText(NETWORK)).toBeInTheDocument();
    expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
  });

  it("shows the generic copy, not the client's 'HTTP 409' placeholder, for a 4xx with no body", async () => {
    server.use(
      http.get('/api/v1/models/{model_id}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 409 }))
      )
    );
    const error = await getModel('model-1').catch((error_: unknown) => error_);

    renderWithProviders(<ApiErrorDisplay error={error} />);

    expect(alert().getByText(GENERIC)).toBeInTheDocument();
    expect(screen.queryByText('HTTP 409')).not.toBeInTheDocument();
  });

  it.each([
    ['an Error', new Error('render failed')],
    ['null', null],
  ])(
    'shows the generic copy for a value that is not an ApiError (%s)',
    (_, error) => {
      renderWithProviders(<ApiErrorDisplay error={error} />);

      expect(alert().getByText(GENERIC)).toBeInTheDocument();
      expect(screen.queryByText('render failed')).not.toBeInTheDocument();
    }
  );

  it('calls onRetry when Try again is pressed', async () => {
    const onRetry = vi.fn();
    const { user } = renderWithProviders(
      <ApiErrorDisplay
        error={new ApiError({ status: 500, message: 'Boom' })}
        onRetry={onRetry}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('offers no retry without onRetry', () => {
    renderWithProviders(
      <ApiErrorDisplay error={new ApiError({ status: 500, message: 'Boom' })} />
    );

    expect(
      screen.queryByRole('button', { name: 'Try again' })
    ).not.toBeInTheDocument();
  });

  it('hides error details in production', () => {
    renderWithProviders(<ApiErrorDisplay error={detailedError()} />);

    expect(screen.queryByText('Error details')).not.toBeInTheDocument();
    expect(
      screen.queryByText('http://localhost:3000/api/v1/models/model-9')
    ).not.toBeInTheDocument();
  });

  describe('in development', () => {
    it('keeps the dev error details collapsed until opened', async () => {
      vi.stubEnv('DEV', true);
      const { user } = renderWithProviders(
        <ApiErrorDisplay error={detailedError()} />
      );
      const type = screen.getByText('ApiError • model_not_found • HTTP 404');

      expect(type).not.toBeVisible();

      await user.click(screen.getByText('Error details'));

      expect(type).toBeVisible();
    });

    it('shows the request URL, message and pretty-printed body in dev details', async () => {
      vi.stubEnv('DEV', true);
      const { user } = renderWithProviders(
        <ApiErrorDisplay error={detailedError()} />
      );

      await user.click(screen.getByText('Error details'));

      expect(
        screen.getByText('http://localhost:3000/api/v1/models/model-9')
      ).toBeVisible();
      expect(screen.getByText('Model model-9 not found')).toBeVisible();
      expect(
        screen.getByText(
          '{ "error": { "code": "model_not_found", "detail": "Model model-9 not found" } }'
        )
      ).toBeVisible();
    });

    it("labels a status-0 error's HTTP status N/A in dev details", async () => {
      vi.stubEnv('DEV', true);
      const { user } = renderWithProviders(
        <ApiErrorDisplay
          error={new ApiError({ status: 0, message: 'Failed to fetch' })}
        />
      );

      await user.click(screen.getByText('Error details'));

      expect(
        screen.getByText('ApiError • network_error • HTTP N/A')
      ).toBeVisible();
    });

    it('shows a text body verbatim in dev details', async () => {
      vi.stubEnv('DEV', true);
      const { user } = renderWithProviders(
        <ApiErrorDisplay
          error={
            new ApiError({
              status: 502,
              message: 'HTTP 502',
              body: '<html><body>502 Bad Gateway</body></html>',
            })
          }
        />
      );

      await user.click(screen.getByText('Error details'));

      expect(
        screen.getByText('<html><body>502 Bad Gateway</body></html>')
      ).toBeVisible();
    });

    it("shows a plain Error's message and stack, without a type line, in dev details", async () => {
      vi.stubEnv('DEV', true);
      const error = new Error('render failed');
      error.stack =
        'Error: render failed\n    at FilesSection (files-section.tsx:42:7)';
      const { user } = renderWithProviders(<ApiErrorDisplay error={error} />);

      await user.click(screen.getByText('Error details'));

      expect(screen.getByText('render failed')).toBeVisible();
      expect(screen.getByText('stack')).toBeVisible();
      expect(
        screen.getByText(
          'Error: render failed at FilesSection (files-section.tsx:42:7)'
        )
      ).toBeVisible();
      expect(screen.queryByText('type')).not.toBeInTheDocument();
    });

    it('leaves a null body out of dev details', async () => {
      vi.stubEnv('DEV', true);
      const { user } = renderWithProviders(
        <ApiErrorDisplay
          error={new ApiError({ status: 500, message: 'HTTP 500', body: null })}
        />
      );

      await user.click(screen.getByText('Error details'));

      expect(screen.getByText('message')).toBeVisible();
      expect(screen.queryByText('body')).not.toBeInTheDocument();
      expect(screen.queryByText('null')).not.toBeInTheDocument();
    });
  });
});
