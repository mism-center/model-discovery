import { describe, expect, it } from 'vitest';

import { recommend } from '~/api/endpoints/cairns';
import { ApiError } from '~/api/client/errors';
import { deferred } from '~/test/deferred';
import { buildEvidenceCard, buildRecommendResponse } from '~/test/factories';
import { errorResponse, http, server } from '~/test/server';

describe('recommend', () => {
  it("posts the question and chat history and resolves to CAIRNS's answer", async () => {
    const bodies: unknown[] = [];
    const ANSWER = buildRecommendResponse({
      answer: 'Two models cover HIV latency.',
      evidence: [buildEvidenceCard()],
      elapsed_seconds: 7.5,
    });
    server.use(
      http.post('/api/v1/cairns/recommend', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(200).json(ANSWER);
      })
    );

    const result = await recommend({
      question: 'Which models cover HIV?',
      chat_history: [['What is MISM?', 'A modelling portal.']],
    });

    expect(bodies).toEqual([
      {
        question: 'Which models cover HIV?',
        chat_history: [['What is MISM?', 'A modelling portal.']],
      },
    ]);
    expect(result).toEqual(ANSWER);
  });

  it('rejects with an AbortError when the caller aborts mid-request', async () => {
    const received = deferred();
    const release = deferred();
    server.use(
      http.post('/api/v1/cairns/recommend', async ({ response }) => {
        received.resolve();
        await release.promise;
        return response(200).json(buildRecommendResponse());
      })
    );

    const controller = new AbortController();
    const pending = recommend(
      { question: 'Which models cover HIV?' },
      { signal: controller.signal }
    );
    await received.promise;
    controller.abort();
    release.resolve();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it("rejects with the gateway's detail when CAIRNS times out", async () => {
    server.use(
      http.post('/api/v1/cairns/recommend', ({ response }) =>
        response.untyped(
          errorResponse(504, {
            code: 'gateway_timeout',
            detail: 'CAIRNS did not answer in time.',
          })
        )
      )
    );

    const error = await recommend({
      question: 'Which models cover HIV?',
    }).catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 504,
      code: 'gateway_timeout',
      message: 'CAIRNS did not answer in time.',
    });
  });
});
