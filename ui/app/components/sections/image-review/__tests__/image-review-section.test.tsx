import { screen, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ModelListItem } from '~/api/endpoints/models';
import { modelKeys } from '~/api/query/models';
import {
  buildErrorResponse,
  buildModelDetail,
  buildModelListItem,
  buildUser,
} from '~/test/factories';
import { createTestQueryClient, renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { ImageReviewSection } from '../image-review-section';

const model = buildModelListItem({
  id: 'model-1',
  name: 'HIV Latency Model',
  image_review_status: 'pending_image_check',
  containers: [
    {
      kind: 'docker',
      file: 'Dockerfile',
      image_name: 'mism/hiv-latency:1.0',
      registry: 'ghcr.io',
    },
  ],
});
const checker = {
  user: buildUser(),
  capabilities: { image_checker: true },
};
const EMPTY_HEADING = 'No images awaiting review';
const ERROR_HEADING = "Couldn't load the image review queue";

let queue: ModelListItem[];
let seen: Record<string, string>[];

function serveQueue() {
  server.use(
    http.get('/api/v1/models', ({ request, response }) => {
      seen.push(Object.fromEntries(new URL(request.url).searchParams));
      return response(200).json({ total: queue.length, results: queue });
    })
  );
}

function failQueue() {
  server.use(
    http.get('/api/v1/models', ({ response }) =>
      response.untyped(HttpResponse.json(buildErrorResponse(), { status: 500 }))
    )
  );
}

function emptyQueueOnReview(status: 'image_approved' | 'image_rejected') {
  server.use(
    http.post('/api/v1/models/{model_id}/image-review', ({ response }) => {
      queue = [];
      return response(200).json(
        buildModelDetail({ id: 'model-1', image_review_status: status })
      );
    })
  );
}

beforeEach(() => {
  queue = [];
  seen = [];
});

describe('ImageReviewSection', () => {
  it("shows the 'Image Review' heading and a Home breadcrumb linking to /", async () => {
    serveQueue();
    renderWithProviders(<ImageReviewSection />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Image Review' })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/'
    );
    await screen.findByRole('heading', { name: EMPTY_HEADING });
  });

  it('requests models filtered to image_review_status=pending_image_check', async () => {
    serveQueue();
    renderWithProviders(<ImageReviewSection />);

    await screen.findByRole('heading', { name: EMPTY_HEADING });

    expect(seen).toEqual([
      { image_review_status: 'pending_image_check', limit: '100' },
    ]);
  });

  it('lists one review card per model awaiting image review, in the order returned', async () => {
    queue = [
      buildModelListItem({
        id: 'model-2',
        name: 'Beta Model',
        image_review_status: 'pending_image_check',
      }),
      buildModelListItem({
        id: 'model-1',
        name: 'Alpha Model',
        image_review_status: 'pending_image_check',
      }),
    ];
    serveQueue();
    renderWithProviders(<ImageReviewSection />);

    const links = await screen.findAllByRole('link', {
      name: /^(Alpha|Beta) Model$/,
    });

    expect(links.map((link) => link.textContent)).toEqual([
      'Beta Model',
      'Alpha Model',
    ]);
  });

  it('shows the empty state when no images await review', async () => {
    serveQueue();
    renderWithProviders(<ImageReviewSection />);

    expect(
      await screen.findByRole('heading', { name: EMPTY_HEADING })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Nothing is waiting on an image review right now.')
    ).toBeInTheDocument();
  });

  it('shows neither the empty state nor an error while the list is loading', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('/api/v1/models', async ({ response }) => {
        await gate;
        return response(200).json({ total: 1, results: [model] });
      })
    );
    renderWithProviders(<ImageReviewSection />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Image Review' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: EMPTY_HEADING })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    release();
    await screen.findByRole('link', { name: 'HIV Latency Model' });
  });

  it("shows 'Couldn't load the image review queue' with a Try again button when the request fails", async () => {
    failQueue();
    renderWithProviders(<ImageReviewSection />);

    expect(
      await screen.findByRole('heading', { name: ERROR_HEADING })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try again' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: EMPTY_HEADING })
    ).not.toBeInTheDocument();
  });

  it('Try again refetches and shows the queue', async () => {
    failQueue();
    const { user } = renderWithProviders(<ImageReviewSection />);
    await screen.findByRole('heading', { name: ERROR_HEADING });
    server.use(
      http.get('/api/v1/models', ({ response }) =>
        response(200).json({ total: 1, results: [model] })
      )
    );

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      await screen.findByRole('link', { name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: ERROR_HEADING })
    ).not.toBeInTheDocument();
  });

  it('renders models already in the query cache without fetching', async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(modelKeys.imageReviewQueue(), {
      total: 1,
      results: [model],
    });

    renderWithProviders(<ImageReviewSection />, { queryClient });

    expect(
      await screen.findByRole('link', { name: 'HIV Latency Model' })
    ).toBeInTheDocument();
  });

  it('removes a model from the queue after its image is approved', async () => {
    queue = [model];
    serveQueue();
    emptyQueueOnReview('image_approved');
    const { user } = renderWithProviders(<ImageReviewSection />, checker);
    await screen.findByRole('link', { name: 'HIV Latency Model' });

    await user.click(screen.getByRole('button', { name: 'Approve' }));

    expect(
      await screen.findByRole('heading', { name: EMPTY_HEADING })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'HIV Latency Model' })
    ).not.toBeInTheDocument();
    expect(seen).toHaveLength(2);
  });

  it('removes a model from the queue after its image is rejected', async () => {
    queue = [model];
    serveQueue();
    emptyQueueOnReview('image_rejected');
    const { user } = renderWithProviders(<ImageReviewSection />, checker);
    await screen.findByRole('link', { name: 'HIV Latency Model' });

    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await screen.findByRole('dialog');
    await user.type(
      screen.getByRole('textbox', { name: 'Reason' }),
      'Base image is missing a pinned digest.'
    );
    await user.click(screen.getByRole('button', { name: 'Reject' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      await screen.findByRole('heading', { name: EMPTY_HEADING })
    ).toBeInTheDocument();
  });
});
