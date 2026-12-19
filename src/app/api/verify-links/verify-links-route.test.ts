import { beforeEach, describe, expect, it } from 'vitest';
import { POST } from './route';
import { rateLimiter } from '@/lib/security/rate-limit';

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/verify-links', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/verify-links', () => {
  beforeEach(() => {
    rateLimiter.reset();
  });

  it('returns snapshot verdicts with cache="snapshot" for demo URLs', async () => {
    const res = await POST(
      makeRequest({
        candidateId: 'cand-01',
        links: [
          {
            url: 'https://www.github.com/lanternfield-demo/lead-router-agent.git/',
            criterionIds: ['C1'],
          },
          { url: 'https://devon-okafor.example.com/', criterionIds: ['C2'] },
        ],
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data).toHaveLength(2);
    expect(json.data[0].cache).toBe('snapshot');
    expect(json.data[0].verdict).toBe('verified_in_artifact');
    expect(json.data[0].criterionIds).toEqual(['C1']);
    expect(json.data[1].cache).toBe('snapshot');
    expect(json.data[1].verdict).toBe('reachable');
    expect(json.trace[0].stage).toBe('verify_links');
  });

  it('returns ok:true with verdict="blocked" for SSRF target 169.254.169.254', async () => {
    const res = await POST(
      makeRequest({
        candidateId: 'cand-ssrf',
        links: [{ url: 'https://169.254.169.254/latest/meta-data/' }],
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data[0].verdict).toBe('blocked');
  });

  it('rejects more than 3 links with HTTP 400', async () => {
    const res = await POST(
      makeRequest({
        candidateId: 'cand-too-many',
        links: [
          { url: 'https://169.254.169.254/1' },
          { url: 'https://169.254.169.254/2' },
          { url: 'https://169.254.169.254/3' },
          { url: 'https://169.254.169.254/4' },
        ],
      }),
    );

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe('bad_request');
  });
});
