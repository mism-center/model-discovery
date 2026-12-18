import { Fragment } from 'react';
import cn from 'classnames';
import { Tooltip } from '@heroui/react';
import { ChevronDownIcon } from '@heroicons/react/24/solid';

import type { ModelDetailResponse } from '~/api/endpoints/models';
import { SectionAbsence, SectionCard, hasItems } from './primitives';

type EntryPoint = NonNullable<ModelDetailResponse['entry_points']>[number];

/**
 * Split an entry point's `purpose` into a card title (its first sentence, end
 * punctuation dropped) and a description (whatever follows). Annotations mostly
 * write one short sentence, so the description is usually empty -- repeating the
 * title underneath it would say the same thing twice. No purpose: the command
 * titles the card, since that is all there is to tell entries apart.
 */
export function entryPointHeading(
  entryPoint: EntryPoint,
  index: number
): { title: string; description: string } {
  const purpose = entryPoint.purpose?.trim() ?? '';
  const [first = ''] = purpose.split(/(?<=[.!?])\s+/);
  const title =
    first.replace(/[.!?]$/, '') ||
    entryPoint.command?.trim() ||
    `Entry point ${index + 1}`;
  return { title, description: purpose.slice(first.length).trim() };
}

/**
 * The two states a visitor sees, read from the structured `verification` field
 * and never from `purpose` (prose such as "not yet validated" goes stale the
 * moment a build runs the entry). Only `verified` counts; failed, skipped, ran
 * with no result, and never built all read "Not verified" -- the same rule the
 * run dialog uses for its warning.
 */
const STATUS = {
  verified: {
    label: 'Verified',
    tooltip: 'Verified to Run',
    tone: 'bg-success-100 text-success-700',
  },
  unverified: {
    label: 'Not verified',
    tooltip: 'Not verified to run',
    tone: 'bg-warning-100 text-warning-700',
  },
} as const;

function StatusPill({ status }: { status: keyof typeof STATUS }) {
  const { label, tooltip, tone } = STATUS[status];
  return (
    <Tooltip content={tooltip} delay={300} closeDelay={100} radius="sm">
      <span
        className={cn(
          'shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold',
          tone
        )}
      >
        {label}
      </span>
    </Tooltip>
  );
}

/** Command, arguments and, for a verified entry, which build proved it. */
function TechnicalDetails({ entryPoint }: { entryPoint: EntryPoint }) {
  const verified = entryPoint.verification?.status === 'verified';
  const { note, job_id: jobId } = entryPoint.verification ?? {};
  return (
    // Native <details>: collapsed by default, keyboard and screen-reader
    // behaviour for free. `group-open` turns the chevron.
    <details className="group mt-2">
      <summary className="ml-auto flex w-fit cursor-pointer list-none items-center gap-1 text-xs text-default-700 hover:text-default-900 [&::-webkit-details-marker]:hidden">
        Technical details
        <ChevronDownIcon
          aria-hidden="true"
          className="size-3 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-2 space-y-2">
        <code className="block rounded bg-default-100 px-2 py-1 font-mono text-xs text-default-900">
          {entryPoint.command}
        </code>
        {hasItems(entryPoint.arguments) && (
          // Two columns, the first sized to the widest flag in this entry, so
          // descriptions start on a common left edge however long the names are.
          <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs">
            {entryPoint.arguments.map((a) => (
              <Fragment key={a.name}>
                <dt className="font-mono text-default-900">{a.name}</dt>
                {/* Always rendered, empty description or not: a skipped cell
                    would slide the next flag into the description column. */}
                <dd className="text-default-800">{a.description}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        {verified && (note || jobId) && (
          <p className="text-xs text-default-700">
            {[note, jobId && `build ${jobId}`].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
    </details>
  );
}

/**
 * What a visitor can run: one card per annotated entry point, titled from its
 * purpose and marked Verified or Not verified, with the command itself folded
 * under "Technical details".
 */
export function ExploreEntryPointsSection({
  model,
}: {
  model: ModelDetailResponse;
}) {
  const entryPoints = model.entry_points ?? [];
  return (
    <SectionCard
      title="Explore entry points"
      description="Explore available entry points for this model."
    >
      {entryPoints.length === 0 ? (
        <SectionAbsence>
          No entry points have been recorded for this model.
        </SectionAbsence>
      ) : (
        <>
          {/* Legend for the pills below, in their own colours. */}
          <p className="mb-4 text-xs leading-relaxed text-default-700">
            <span className="font-semibold text-success-700">Verified</span>{' '}
            entry points ran successfully when this model&apos;s environment was
            built and tested.{' '}
            <span className="font-semibold text-warning-700">Not verified</span>{' '}
            ones failed or were not tested, so they may not work as expected.
          </p>
          <p className="text-2xl font-semibold text-default-900">
            {entryPoints.length}
          </p>
          <p className="text-xs text-default-700">
            {entryPoints.length === 1
              ? 'Available entry point'
              : 'Available entry points'}
          </p>
          <ul className="mt-4 divide-y divide-default-200 border-t border-default-200">
            {entryPoints.map((e, i) => {
              const { title, description } = entryPointHeading(e, i);
              return (
                <li key={`${e.command}-${i}`} className="py-4">
                  <div className="flex items-start justify-between gap-4">
                    <h3 className="text-sm font-semibold text-default-900">
                      {title}
                    </h3>
                    <StatusPill
                      status={
                        e.verification?.status === 'verified'
                          ? 'verified'
                          : 'unverified'
                      }
                    />
                  </div>
                  {description && (
                    <p className="mt-1 text-sm text-default-800">
                      {description}
                    </p>
                  )}
                  <TechnicalDetails entryPoint={e} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </SectionCard>
  );
}
