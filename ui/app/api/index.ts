export { apiClient } from './client/client';
export { ApiError } from './client/errors';

export {
  searchResources,
  type SearchRequest,
  type SearchResponse,
  type SearchSort,
  type SearchResultItem,
  type SearchRecord,
  type SearchResultRun,
  type AggResult,
  type AggBucket,
} from './endpoints/search';

export { type Publication } from './types';

export {
  executeModelRun,
  listModelRuns,
  getRun,
  cancelRun,
  isTerminalStatus,
  TERMINAL_RUN_STATUSES,
  type ExecuteRunRequest,
  type ExecuteRunResponse,
  type ModelRunDetailsResponse,
  type ModelRunDetailItem,
  type RunDetailResponse,
  type RunDetailItem,
  type RunStatus,
  type ResourceSummaryItem,
} from './endpoints/runs';

export {
  listResourceFiles,
  resourceDownloadUrl,
  fetchResourceFileText,
  TEXT_PREVIEW_MAX_BYTES,
  type ResourceFileItem,
  type ResourceFilesResponse,
} from './endpoints/resources';

export {
  getModel,
  reviewModelMetadata,
  submitModelContainerImage,
  reviewModelContainerImage,
  type ArgumentDTO,
  type ComputeDTO,
  type ContactDTO,
  type ContainerDTO,
  type DependencyDTO,
  type EntryPointDTO,
  type IODetailDTO,
  type ModelDetailResponse,
  type RegisterModelResponse,
  type RelatedResourceDTO,
  type TestSpecDTO,
  type ReviewMetadataPackageRequest,
  type SubmitContainerImageRequest,
  type ReviewContainerImageRequest,
} from './endpoints/models';
