import { motion } from 'framer-motion';
import { Pagination } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { useSearch } from '~/search/context/search-context';
import { useUser } from '~/api/auth/user';
import type { ModelListItem } from '~/api/endpoints/models';
import {
  ownPendingReviewModelsQueryOptions,
  pendingImageReviewModelsQueryOptions,
} from '~/api/query/models';
import { ApiErrorDisplay } from '~/components/common/api-error-display';
import { SearchResult } from './search-result';
import { PendingReviewCard } from './pending-review-card';
import { PendingImageReviewCard } from './pending-image-review-card';
import { ResultSkeleton } from './skeleton';
import { SearchResultsHeader } from './search-header';

// ── Motion config ─────────────────────────────────────────────────────────────

const motionTransition = {
  type: 'spring',
  bounce: 0,
  duration: 0.3,
} as const;

// ── PendingReviewSection ──────────────────────────────────────────────────────

function PendingReviewSection({ models }: { models: ModelListItem[] }) {
  if (models.length === 0) return null;

  return (
    <div className="mb-6">
      <p className="text-[11px] font-bold uppercase tracking-widest text-default-500 px-6 mb-1">
        Annotation Review
      </p>
      <div className="flex flex-col">
        {models.map((model) => (
          <PendingReviewCard key={model.id} model={model} />
        ))}
      </div>
      <div className="border-b border-default-200 mx-6 mt-2" />
    </div>
  );
}

// ── PendingImageReviewSection ─────────────────────────────────────────────────

function PendingImageReviewSection({ models }: { models: ModelListItem[] }) {
  if (models.length === 0) return null;

  return (
    <div className="mb-6">
      <p className="text-[11px] font-bold uppercase tracking-widest text-default-500 px-6 mb-1">
        Image Pending Review
      </p>
      <div className="flex flex-col">
        {models.map((model) => (
          <PendingImageReviewCard key={model.id} model={model} />
        ))}
      </div>
      <div className="border-b border-default-200 mx-6 mt-2" />
    </div>
  );
}

// ── SearchResultsContent ──────────────────────────────────────────────────────

function SearchResultsContent() {
  const { state, data, isLoading, error, refetch } = useSearch();

  if (error) {
    return (
      <ApiErrorDisplay error={error} title="Search failed" onRetry={refetch} />
    );
  }

  const results = data?.results ?? [];

  return (
    <motion.div
      key={state.resourceType}
      transition={motionTransition}
      className="flex flex-col gap-2"
    >
      {isLoading &&
        Array.from({ length: 5 }).map((_, i) => (
          <motion.div
            key={i}
            layout
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={motionTransition}
          >
            <ResultSkeleton />
          </motion.div>
        ))}
      {!isLoading &&
        results.map((result) => (
          <SearchResult key={result.record.id} result={result} />
        ))}
    </motion.div>
  );
}

// ── SearchResultsPagination ───────────────────────────────────────────────────

function SearchResultsPagination() {
  const { state, data, isLoading, setOffset } = useSearch();

  if (!data || isLoading) return null;

  const { total } = data;
  const { offset, limit } = state;
  const totalPages = Math.ceil(total / limit);

  if (totalPages <= 1) return null;

  const currentPage = Math.floor(offset / limit) + 1;

  return (
    <div className="flex justify-center mt-8">
      <Pagination
        total={totalPages}
        page={currentPage}
        onChange={(page) => setOffset((page - 1) * limit)}
        showControls
        classNames={{
          cursor: 'bg-primary text-white font-bold',
          prev: 'data-[disabled=true]:text-default-600',
          next: 'data-[disabled=true]:text-default-600',
        }}
      />
    </div>
  );
}

// ── SearchResults (root) ──────────────────────────────────────────────────────

export function SearchResults() {
  const { state, data } = useSearch();
  const [searchParams] = useSearchParams();
  const { user } = useUser();

  const isModelTab = state.resourceType === 'model';

  // The signed-in user's own models awaiting review, switched on by URL params
  // (e.g. ?registration_status=pending_review from admin page links). These are
  // not search facets, so they are read from the params directly.
  const pendingReviewOn =
    isModelTab &&
    searchParams.getAll('registration_status').includes('pending_review');
  const imagePendingReviewOn =
    isModelTab &&
    searchParams.getAll('image_review_status').includes('pending_image_check');

  const owner = user?.sub ?? '';
  const pendingReview = useQuery({
    ...ownPendingReviewModelsQueryOptions(owner),
    enabled: pendingReviewOn && Boolean(user),
  });
  const imagePendingReview = useQuery({
    ...pendingImageReviewModelsQueryOptions(owner),
    enabled: imagePendingReviewOn && Boolean(user),
  });

  // When a status param is set, render the matching owner section instead of
  // the search results.
  const ownerQueries = [
    ...(pendingReviewOn ? [pendingReview] : []),
    ...(imagePendingReviewOn ? [imagePendingReview] : []),
  ];
  const showMainResults = ownerQueries.length === 0;
  const ownerError = ownerQueries.find((query) => query.error)?.error;
  const ownerLoading = ownerQueries.some((query) => query.isLoading);
  let total: number | undefined;
  if (showMainResults) {
    total = data?.total;
  } else if (!ownerError && !ownerLoading) {
    total = 0;
    for (const query of ownerQueries) total += query.data?.total ?? 0;
  }

  return (
    <div className="flex flex-col w-full grow p-10">
      <SearchResultsHeader total={total} />
      {ownerError && (
        <ApiErrorDisplay
          error={ownerError}
          title="Couldn't load your models"
          onRetry={() => {
            for (const query of ownerQueries) void query.refetch();
          }}
        />
      )}
      {ownerLoading && <ResultSkeleton />}
      {pendingReviewOn && (
        <PendingReviewSection models={pendingReview.data?.results ?? []} />
      )}
      {imagePendingReviewOn && (
        <PendingImageReviewSection
          models={imagePendingReview.data?.results ?? []}
        />
      )}
      {showMainResults && <SearchResultsContent />}
      {showMainResults && <SearchResultsPagination />}
    </div>
  );
}
