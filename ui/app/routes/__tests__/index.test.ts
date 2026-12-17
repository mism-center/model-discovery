import { describe, expect, it } from 'vitest';

import { loaderArgs } from '~/test/route';
import { loader } from '../index';

describe('index loader', () => {
  it('redirects / to /search with a temporary redirect', () => {
    const response = loader(loaderArgs<typeof loader>('/'));

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/search');
  });

  it('carries the query string over to /search', () => {
    const response = loader(
      loaderArgs<typeof loader>(
        '/?q=hiv&model_scales=cellular&model_scales=tissue_level'
      )
    );

    expect(response.headers.get('Location')).toBe(
      '/search?q=hiv&model_scales=cellular&model_scales=tissue_level'
    );
  });

  it("carries a failed sign-in's auth_error over so the banner can still show it", () => {
    const response = loader(
      loaderArgs<typeof loader>('/?auth_error=access_denied')
    );

    expect(response.headers.get('Location')).toBe(
      '/search?auth_error=access_denied'
    );
  });
});
