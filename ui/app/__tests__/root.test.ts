import { describe, expect, it } from 'vitest';

import {
  capabilitiesQueryKey,
  type AuthCapabilities,
} from '~/api/auth/capabilities';
import { userQueryKey } from '~/api/auth/user';
import { buildCapabilities, buildUser } from '~/test/factories';
import { hydrated, loaderArgs } from '~/test/route';
import { authHandlers, errorResponse, http, server } from '~/test/server';
import { links, loader, meta } from '../root';

const meOk = () =>
  http.get('/api/auth/me', ({ response }) => response(200).json(buildUser()));
const capabilitiesOk = (overrides: Partial<AuthCapabilities> = {}) =>
  http.get('/api/auth/capabilities', ({ response }) =>
    response(200).json(buildCapabilities(overrides))
  );
const serverError = () => errorResponse(500);

describe('root meta', () => {
  it('sets the site-wide default title and description', () => {
    expect(meta()).toEqual([
      { title: 'Multiscale Model Portal | MISM' },
      {
        name: 'description',
        content: 'Multiscale Immune Systems Modeling - Multiscale Model Portal',
      },
    ]);
  });
});

describe('root links', () => {
  it('links the SVG favicon', () => {
    expect(links()).toEqual([
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    ]);
  });
});

describe('root loader', () => {
  it('hydrates the signed-in user and their capabilities', async () => {
    server.use(
      ...authHandlers({
        user: buildUser(),
        capabilities: { executor: true },
      })
    );

    const { dehydratedState } = await loader(loaderArgs<typeof loader>('/'));
    const client = hydrated(dehydratedState);

    expect(client.getQueryData(userQueryKey)).toEqual(buildUser());
    expect(client.getQueryData(capabilitiesQueryKey)).toEqual(
      buildCapabilities({ executor: true })
    );
  });

  it('hydrates a definite signed-out state for an anonymous visitor', async () => {
    server.use(...authHandlers());

    const { dehydratedState } = await loader(loaderArgs<typeof loader>('/'));
    const client = hydrated(dehydratedState);

    expect(client.getQueryData(userQueryKey)).toBeNull();
    expect(client.getQueryData(capabilitiesQueryKey)).toEqual(
      buildCapabilities()
    );
  });

  it("forwards the visitor's cookie to both auth requests", async () => {
    const cookies: Record<string, string | null> = {};
    server.use(
      http.get('/api/auth/me', ({ request, response }) => {
        cookies.me = request.headers.get('cookie');
        return response(200).json(buildUser());
      }),
      http.get('/api/auth/capabilities', ({ request, response }) => {
        cookies.capabilities = request.headers.get('cookie');
        return response(200).json(buildCapabilities());
      })
    );

    await loader(
      loaderArgs<typeof loader>('/', {
        headers: { cookie: 'mism_session=abc' },
      })
    );

    expect(cookies).toEqual({
      me: 'mism_session=abc',
      capabilities: 'mism_session=abc',
    });
  });

  it('still renders the app when the user request fails', async () => {
    server.use(
      http.get('/api/auth/me', ({ response }) =>
        response.untyped(serverError())
      ),
      capabilitiesOk()
    );

    const { dehydratedState } = await loader(loaderArgs<typeof loader>('/'));
    const client = hydrated(dehydratedState);

    expect(client.getQueryState(userQueryKey)).toBeUndefined();
    expect(client.getQueryData(capabilitiesQueryKey)).toEqual(
      buildCapabilities()
    );
  });

  it('still renders the app when the capabilities request fails', async () => {
    server.use(
      meOk(),
      http.get('/api/auth/capabilities', ({ response }) =>
        response.untyped(serverError())
      )
    );

    const { dehydratedState } = await loader(loaderArgs<typeof loader>('/'));
    const client = hydrated(dehydratedState);

    expect(client.getQueryState(capabilitiesQueryKey)).toBeUndefined();
    expect(client.getQueryData(userQueryKey)).toEqual(buildUser());
  });
});
