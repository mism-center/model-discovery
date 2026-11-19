import type { AuthCapabilities } from '~/api/auth/capabilities';
import type { CurrentUser } from '~/api/auth/user';
import type { components } from '~/api/generated/schema';

type Schemas = components['schemas'];

// Each builder returns a minimal valid value of its schema type. Models default
// to approved, published and not executable; override what a test is about.

export function buildUser(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    sub: 'user-1',
    iss: 'https://auth.test/realms/mism',
    scopes: [],
    email: 'ada@example.org',
    name: 'Ada Lovelace',
    preferred_username: 'ada',
    ...overrides,
  };
}

export function buildCapabilities(
  overrides: Partial<AuthCapabilities> = {}
): AuthCapabilities {
  return {
    uploader: false,
    upload_reviewer: false,
    image_checker: false,
    executor: false,
    ...overrides,
  };
}

export function buildAuthor(
  overrides: Partial<Schemas['AuthorDTO']> = {}
): Schemas['AuthorDTO'] {
  return {
    name: 'Grace Hopper',
    orcid: '',
    affiliation: '',
    role: '',
    ...overrides,
  };
}

export function buildPublication(
  overrides: Partial<Schemas['PublicationDTO']> = {}
): Schemas['PublicationDTO'] {
  return {
    title: 'A multiscale model of HIV latency',
    doi: '',
    pmid: '',
    url: '',
    citation: '',
    ...overrides,
  };
}

const resource = {
  id: 'model-1',
  name: 'HIV Latency Model',
  resource_type: 'model',
  location_uri: 'irods://mism/models/model-1',
  description: 'Agent-based model of HIV latency in CD4+ T cells.',
  version: '1.0.0',
  status: 'active',
  owner: 'user-1',
  organization: '',
  contact_email: '',
  digest_sha256: '',
  license: '',
  execution_ref: '',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const sourced = {
  source_repository: '',
  source_identifier: '',
  source_url: '',
  source_revision: '',
};

export function buildResourceSummary(
  overrides: Partial<Schemas['ResourceSummaryItem']> = {}
): Schemas['ResourceSummaryItem'] {
  return { ...resource, ...overrides };
}

export function buildSearchResult(
  overrides: Partial<Schemas['SearchResultItem']> = {}
): Schemas['SearchResultItem'] {
  return {
    ...resource,
    ...sourced,
    env_build_status: '',
    can_execute: false,
    ...overrides,
  };
}

export function buildModelListItem(
  overrides: Partial<Schemas['ModelListItem']> = {}
): Schemas['ModelListItem'] {
  return {
    ...resource,
    ...sourced,
    registration_status: 'approved',
    image_review_status: '',
    ...overrides,
  };
}

export function buildModelDetail(
  overrides: Partial<Schemas['ModelDetailResponse']> = {}
): Schemas['ModelDetailResponse'] {
  return {
    ...resource,
    ...sourced,
    registration_status: 'approved',
    env_build_status: '',
    metadata_reviewed_by: '',
    metadata_rejection_reason: '',
    image_review_status: '',
    image_reviewed_by: '',
    image_rejection_reason: '',
    can_execute: false,
    short_description: '',
    determinism: '',
    time_dynamics: '',
    spatial: '',
    execution_status: '',
    language_name: '',
    language_version: '',
    execution_notes: '',
    ...overrides,
  };
}

export function buildRun(
  overrides: Partial<Schemas['RunDetailItem']> = {}
): Schemas['RunDetailItem'] {
  return {
    id: 'run-1',
    model_id: 'model-1',
    model_version: '1.0.0',
    status: 'running',
    error_message: '',
    log_uri: '',
    triggered_by: 'user-1',
    notes: '',
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

export function buildUserRun(
  overrides: Partial<Schemas['UserRunItem']> = {}
): Schemas['UserRunItem'] {
  return {
    model: buildResourceSummary(),
    run: buildRun(),
    input_resources: [],
    output_resources: [],
    ...overrides,
  };
}

export function buildResourceFile(
  overrides: Partial<Schemas['ResourceFileItem']> = {}
): Schemas['ResourceFileItem'] {
  return {
    path: 'README.md',
    name: 'README.md',
    size_bytes: 1024,
    is_dir: false,
    modified_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

/** The `{ error: { code, detail } }` body every backend error response uses. */
export function buildErrorResponse(
  overrides: Partial<Schemas['ErrorResponse']['error']> = {}
): Schemas['ErrorResponse'] {
  return {
    error: {
      code: 'internal_error',
      detail: 'Something went wrong',
      ...overrides,
    },
  };
}
