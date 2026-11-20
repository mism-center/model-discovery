import type { AuthCapabilities } from '~/api/auth/capabilities';
import type { CurrentUser } from '~/api/auth/user';
import type { components } from '~/api/generated/schema';
import type { ChatTurn, Conversation } from '~/chat/state/types';

type Schemas = components['schemas'];

// Each builder returns a minimal valid value of its type. Models default to
// approved, published and not executable, runs to completed, and lists to
// empty; override what a test is about.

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
    status: 'completed',
    error_message: '',
    log_uri: '',
    triggered_by: 'user-1',
    notes: '',
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

export function buildModelRun(
  overrides: Partial<Schemas['ModelRunDetailItem']> = {}
): Schemas['ModelRunDetailItem'] {
  return {
    run: buildRun(),
    input_resources: [],
    output_resources: [],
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

export function buildRegisterModelResponse(
  overrides: Partial<Schemas['RegisterModelResponse']> = {}
): Schemas['RegisterModelResponse'] {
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
    ...overrides,
  };
}

export function buildContainer(
  overrides: Partial<Schemas['ContainerDTO']> = {}
): Schemas['ContainerDTO'] {
  return {
    kind: 'docker',
    file: '',
    image_name: 'ghcr.io/mism/hiv-latency:1.0.0',
    registry: 'ghcr.io',
    ...overrides,
  };
}

export function buildEntryPoint(
  overrides: Partial<Schemas['EntryPointDTO']> = {}
): Schemas['EntryPointDTO'] {
  return { command: 'python run.py', purpose: '', arguments: [], ...overrides };
}

export function buildArgument(
  overrides: Partial<Schemas['ArgumentDTO']> = {}
): Schemas['ArgumentDTO'] {
  return {
    name: 'steps',
    description: '',
    data_type: 'string',
    position: 0,
    ...overrides,
  };
}

export function buildDependency(
  overrides: Partial<Schemas['DependencyDTO']> = {}
): Schemas['DependencyDTO'] {
  return {
    name: 'numpy',
    version_constraint: '',
    kind: '',
    group: '',
    ...overrides,
  };
}

export function buildCompute(
  overrides: Partial<Schemas['ComputeDTO']> = {}
): Schemas['ComputeDTO'] {
  return { parallelism: '', typical_runtime_unit: '', ...overrides };
}

export function buildIOSlot(
  overrides: Partial<Schemas['IOSlotDTO']> = {}
): Schemas['IOSlotDTO'] {
  return { name: 'input', required: true, description: '', ...overrides };
}

export function buildModelListResponse(
  results: Schemas['ModelListItem'][] = [],
  overrides: Partial<Schemas['ModelListResponse']> = {}
): Schemas['ModelListResponse'] {
  return { total: results.length, results, ...overrides };
}

export function buildSearchResponse(
  results: Schemas['SearchResultItem'][] = [],
  overrides: Partial<Schemas['SearchResponse']> = {}
): Schemas['SearchResponse'] {
  return { total: results.length, results, aggs: {}, ...overrides };
}

export function buildUserRunsResponse(
  runs: Schemas['UserRunItem'][] = [],
  overrides: Partial<Schemas['UserRunsResponse']> = {}
): Schemas['UserRunsResponse'] {
  return { runs, total: runs.length, ...overrides };
}

export function buildModelRunsResponse(
  runs: Schemas['ModelRunDetailItem'][] = [],
  overrides: Partial<Schemas['ModelRunDetailsResponse']> = {}
): Schemas['ModelRunDetailsResponse'] {
  return {
    model: buildResourceSummary(),
    runs,
    total: runs.length,
    ...overrides,
  };
}

export function buildResourceFilesResponse(
  files: Schemas['ResourceFileItem'][] = [],
  overrides: Partial<Schemas['ResourceFilesResponse']> = {}
): Schemas['ResourceFilesResponse'] {
  return {
    resource_id: resource.id,
    location_uri: resource.location_uri,
    files,
    total: files.length,
    ...overrides,
  };
}

export function buildToolMetadata(
  overrides: Partial<Schemas['CairnsToolMetadataDTO']> = {}
): Schemas['CairnsToolMetadataDTO'] {
  return {
    identifier: 'BIOMD0000000663',
    name: 'Wodarz2007 - HIV/CD4 T-cell interaction',
    description: '',
    url: '',
    version: '',
    license: '',
    ...overrides,
  };
}

export function buildEvidenceCard(
  overrides: Partial<Schemas['CairnsEvidenceCardDTO']> = {}
): Schemas['CairnsEvidenceCardDTO'] {
  return {
    tool_id: 'biomodels_biomd0000000663',
    name: 'Wodarz2007 - HIV/CD4 T-cell interaction',
    source: 'BioModels',
    score: 0,
    snippet: '',
    url: '',
    ...overrides,
  };
}

export function buildRecommendResponse(
  overrides: Partial<Schemas['CairnsRecommendResponse']> = {}
): Schemas['CairnsRecommendResponse'] {
  return {
    answer: 'Several models cover HIV.',
    evidence: [],
    elapsed_seconds: 8.2,
    ...overrides,
  };
}

export function buildChatTurn(overrides: Partial<ChatTurn> = {}): ChatTurn {
  return {
    id: 'turn-1',
    question: 'Which models cover HIV?',
    askedAt: 1_700_000_000_000,
    status: 'answered',
    answer: 'Several models cover HIV.',
    ...overrides,
  };
}

export function buildConversation(
  overrides: Partial<Conversation> = {}
): Conversation {
  return { id: 'c1', createdAt: 1_700_000_000_000, turns: [], ...overrides };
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
