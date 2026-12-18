import { Fragment } from 'react';
import { Tooltip } from '@heroui/react';
import { ChevronDownIcon } from '@heroicons/react/24/solid';

import type { ModelDetailResponse } from '~/api/endpoints/models';
import {
  EntryPointStatusPill,
  entryPointHeading,
  isVerified,
} from '~/components/common/entry-point-status';
import { SectionAbsence, SectionCard, hasItems } from './primitives';

type EntryPoint = NonNullable<ModelDetailResponse['entry_points']>[number];

/** The shared pill, plus hover text saying what it means. */
function StatusPill({ verified }: { verified: boolean }) {
  return (
    <Tooltip
      content={verified ? 'Verified to Run' : 'Not verified to run'}
      delay={300}
      closeDelay={100}
      radius="sm"
    >
      <span className="shrink-0">
        <EntryPointStatusPill verified={verified} />
      </span>
    </Tooltip>
  );
}

/** Command, arguments and, for a verified entry, which build proved it. */
function TechnicalDetails({ entryPoint }: { entryPoint: EntryPoint }) {
  const verified = isVerified(entryPoint);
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
                    <StatusPill verified={isVerified(e)} />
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
