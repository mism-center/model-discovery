import { describe, expect, it, vi } from 'vitest';

import {
  browserApiBaseUrl,
  resolveTusdPlaceholderUrl,
  serverApiBaseUrl,
} from '../env';

const TUSD_TABLE: Array<[string | undefined, string]> = [
  ['https://tusd.example.org', 'https://tusd.example.org'],
  [undefined, 'http://localhost:8000'],
];

describe('browserApiBaseUrl', () => {
  it('is empty so browser requests stay same-origin', () => {
    expect(browserApiBaseUrl()).toBe('');
  });
});

describe('serverApiBaseUrl', () => {
  it('returns the configured gateway origin', () => {
    vi.stubEnv('API_BASE_URL', 'http://discovery-gateway:8000');
    expect(serverApiBaseUrl()).toBe('http://discovery-gateway:8000');
  });

  it('strips a trailing slash', () => {
    vi.stubEnv('API_BASE_URL', 'http://discovery-gateway:8000/');
    expect(serverApiBaseUrl()).toBe('http://discovery-gateway:8000');
  });

  it.each([undefined, ''])(
    'throws a configuration error when API_BASE_URL is unset or empty (%j)',
    (value) => {
      vi.stubEnv('API_BASE_URL', value);
      expect(() => serverApiBaseUrl()).toThrow('API_BASE_URL is not set');
    }
  );
});

describe('resolveTusdPlaceholderUrl', () => {
  it.each(TUSD_TABLE)(
    'on the server returns VITE_TUSD_PLACEHOLDER_URL, else http://localhost:8000 (%j)',
    (value, expected) => {
      vi.stubEnv('VITE_TUSD_PLACEHOLDER_URL', value);
      expect(resolveTusdPlaceholderUrl()).toBe(expected);
    }
  );

  it.each(TUSD_TABLE)(
    'in the browser returns VITE_TUSD_PLACEHOLDER_URL, else http://localhost:8000 (%j)',
    (value, expected) => {
      vi.stubGlobal('window', {});
      vi.stubEnv('VITE_TUSD_PLACEHOLDER_URL', value);
      expect(resolveTusdPlaceholderUrl()).toBe(expected);
    }
  );
});
