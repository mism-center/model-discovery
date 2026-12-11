import cn from 'classnames';
import { Button } from '@heroui/react';
import { BookmarkIcon } from '@heroicons/react/24/outline';
import {
  ArrowTopRightOnSquareIcon,
  CalendarIcon,
  CircleStackIcon,
} from '@heroicons/react/16/solid';
import { DocumentIcon } from '@heroicons/react/24/solid';
import { QuotationMarkIcon } from '@sidekickicons/react/16/solid';
import { Link } from 'react-router';

import type { SearchResultItem } from '~/api';
import { ExecutionPill, SourcePill } from '~/components/common/model-pills';
import { formatBytes, formatMonthYear } from '~/utils/format';
import { AuthorListTooltip } from './author-list-tooltip';
import { RunControls } from './run-controls';

const MDSC_ID_PREFIX = 'mdsc:';

interface SearchResultProps {
  result: SearchResultItem;
}

export function SearchResult({ result }: SearchResultProps) {
  const { record, run } = result;
  const isModel = record.resource_type !== 'dataset';
  const mdscId = record.id.startsWith(MDSC_ID_PREFIX)
    ? record.id.slice(MDSC_ID_PREFIX.length)
    : undefined;
  // An MDSC model opens its details page; MDSC datasets stay unlinked until a
  // dataset details route exists. Other catalogs link to their own page.
  let detailsPath: string | undefined;
  let externalUrl: string | undefined;
  if (mdscId) {
    if (isModel) detailsPath = `/models/${mdscId}`;
  } else if (record.url) {
    externalUrl = record.url;
  }

  const formatTags = record.format_tags;
  const authors = record.authors;
  const publications = record.publications;
  const executable = record.mdsc?.runnable === true;

  // Prefer the dedicated publication date when available; fall back to the
  // row's created_at so we can at least render something otherwise.
  const displayDate = record.date_published ?? record.created_at;

  const titleText = (
    <span
      className={cn(
        'relative inline-block',
        'after:absolute after:w-full after:h-0.5 after:-bottom-px after:left-0',
        'after:bg-primary after:content-[""]',
        'after:scale-x-0 after:origin-right after:transition-transform after:duration-150 after:ease-in-out',
        'group-hover:after:scale-x-100 group-hover:after:origin-left',
        'after:delay-0 group-hover:after:delay-150'
      )}
    >
      {record.name}
    </span>
  );
  // Covers the whole card, so clicking anywhere in it opens the link. The
  // action buttons sit above it via `relative z-10`.
  const cardOverlay = (
    <span className="absolute inset-0 z-0" aria-hidden="true" />
  );

  let title: React.ReactNode = record.name;
  if (detailsPath) {
    title = (
      <Link to={detailsPath} className="outline-none">
        {cardOverlay}
        {titleText}
      </Link>
    );
  } else if (externalUrl) {
    title = (
      <a
        href={externalUrl}
        target="_blank"
        rel="noreferrer noopener"
        className="outline-none"
      >
        {cardOverlay}
        {titleText}
        <ArrowTopRightOnSquareIcon
          className="inline size-4 ml-1.5 align-baseline"
          aria-hidden="true"
        />{' '}
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }

  return (
    <div
      className={cn(
        'group relative p-6 rounded-2xl',
        'flex items-stretch justify-between gap-6',
        'transition-all duration-200',
        'bg-transparent hover:bg-primary/4',
        'hover:shadow-sm hover:shadow-primary/5 hover:-translate-y-px'
      )}
    >
      {/* Left content */}
      <div className="flex-1 min-w-0">
        {/* Execution badge (models only). Featured/starred isn't modeled by
            the API yet; if/when it is, add back here. Search is gated to
            approved models, so no registration-status badge belongs here. */}
        {isModel && (
          <div className="flex items-center flex-wrap gap-x-3 gap-y-3 min-h-8 mb-1">
            <div className="flex flex-wrap items-center gap-2">
              <ExecutionPill executable={executable} />
              <SourcePill repository={record.source_repository} />
            </div>
          </div>
        )}

        {/*
         * Title. Deliberately *not* `relative`: the title's `cardOverlay` is
         * `absolute inset-0`, so it resolves against the nearest positioned
         * ancestor — and while that was this `h3` (which is `w-fit`) the overlay
         * only ever covered the title text, not the card. The underline's
         * positioning context moved to an inner span so the card can be the one
         * that counts.
         */}
        <h3 className="w-fit text-xl font-bold font-headline text-primary">
          {title}
        </h3>

        {/* Description */}
        {record.description && (
          <p className="text-sm text-default-800 line-clamp-2 mt-2 leading-relaxed">
            {record.description}
          </p>
        )}

        {record.model_scales.length > 0 || record.topics.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 mt-3">
            {record.model_scales.map((scale) => (
              <span
                key={scale}
                className={cn(
                  'px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase tracking-tighter',
                  'bg-primary-100 text-primary/80'
                )}
              >
                {scale}
              </span>
            ))}
            {record.topics.map((topic) => (
              <span
                key={topic.curie ?? topic.label}
                className={cn(
                  'px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase tracking-tighter',
                  'bg-default-200 text-default-900/90'
                )}
              >
                {topic.label}
              </span>
            ))}
          </div>
        ) : null}

        {/* Metadata row */}
        <div className="flex items-center gap-4 mt-3 min-h-8">
          <div
            className={cn(
              'flex flex-wrap items-center gap-x-4 gap-y-2',
              'text-[11px] text-default-800 uppercase tracking-tight'
            )}
          >
            <AuthorListTooltip authors={authors} />
            {displayDate && (
              <div className="flex items-center gap-1.5">
                <CalendarIcon className="size-3.5" />
                <span>{formatMonthYear(displayDate)}</span>
              </div>
            )}
            {formatTags.length > 0 && (
              <div className="flex items-center gap-1.5">
                <DocumentIcon className="size-3.5" />
                <span className="uppercase tracking-wider">
                  {formatTags.join(' / ')}
                </span>
              </div>
            )}
            {typeof record.size_bytes === 'number' && (
              <div className="flex items-center gap-1.5">
                <CircleStackIcon className="size-3.5" />
                {formatBytes(record.size_bytes)}
              </div>
            )}
            {publications.length > 0 && (
              <div className="flex items-center gap-1.5">
                <QuotationMarkIcon className="size-3.5 mb-1" />
                <span>
                  {publications.length}{' '}
                  {publications.length === 1 ? 'Publication' : 'Publications'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Right side actions. `relative z-10` keeps these above the title's
          full-card overlay link so clicks here don't navigate to details. */}
      <div className="relative z-10 flex flex-col justify-between items-end">
        <Button
          variant="flat"
          size="sm"
          isIconOnly
          aria-label={`Bookmark ${record.name}`}
          className={cn(
            'bg-transparent rounded-lg hover:opacity-100! active:opacity-90!',
            'text-primary hover:bg-primary hover:text-white'
          )}
          onPress={() =>
            console.log('bookmark', record.resource_type, record.id)
          }
        >
          <BookmarkIcon className="size-5" />
        </Button>

        {/*
         * No "View details" button. The card is the link — the title's overlay
         * covers it, the title underlines on hover and the card tints and lifts —
         * so an explicit button was a second tab stop to the same place, and
         * every comparable result list treats the row itself as the link. That
         * leaves the row one action, which is the consequential one.
         */}
        {run && mdscId && (
          <RunControls model={{ ...run, id: mdscId, name: record.name }} />
        )}
      </div>
    </div>
  );
}
