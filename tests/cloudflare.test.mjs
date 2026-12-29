import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../dist/worker/index.js', import.meta.url), 'utf8');
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const origin = 'https://preview.example';

for (const [path, contentType] of [['/', 'text/html'], ['/tools', 'text/html'], ['/sitemap.xml', 'application/xml'], ['/robots.txt', 'text/plain'], ['/llms.txt', 'text/plain']]) {
  test(`serves ${path} with deployment-specific metadata`, async () => {
    const env = {
      ASSETS: {
        fetch: async () => new Response('__SITE_URL__/og-image.svg', {
          headers: {
            'Content-Type': contentType,
            'Content-Length': '26',
            'ETag': 'original-asset',
            'Content-Security-Policy': "default-src 'self'",
          },
        }),
      },
    };
    const response = await worker.fetch(new Request(origin + path), env, {});
    assert.equal(response.status, 200);
    assert.equal(await response.text(), origin + '/og-image.svg');
    assert.equal(response.headers.get('Content-Length'), null);
    assert.equal(response.headers.get('ETag'), null);
    assert.equal(response.headers.get('Content-Security-Policy'), "default-src 'self'");
  });
}

test('frontend assets do not call the original owner or load development CSS', async () => {
  for (const file of ['app.js', 'index.html', 'tools.html', '_headers', '_redirects']) {
    const content = await readFile(new URL(`../frontend/${file}`, import.meta.url), 'utf8');
    assert.ok(!content.includes('audit-api.sprawf.workers.dev'), file);
    assert.ok(!content.includes('geoscoreapp.pages.dev'), file);
    assert.ok(!content.includes('cdn.tailwindcss.com'), file);
    assert.ok(!content.includes('faab01a9e51d436c9d34f5902b5567e9'), file);
  }
  const headers = await readFile(new URL('../frontend/_headers', import.meta.url), 'utf8');
  assert.ok(headers.includes('https://us.aws.cdn.hf.co'));
});

test('preserves missing asset responses', async () => {
  const response = await worker.fetch(new Request(origin + '/missing'), {
    ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) },
  }, {});
  assert.equal(response.status, 404);
  assert.equal(await response.text(), 'Not found');
});

test('keeps unknown API routes out of the static frontend', async () => {
  const response = await worker.fetch(new Request(origin + '/api/missing'), {}, {});
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found' });
});

test('rejects invalid audit domains before using bindings', async () => {
  const response = await worker.fetch(new Request(origin + '/api/audit/invalid'), {}, {});
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Invalid domain' });
});

test('AI routes use the supported Cloudflare text generation model', async () => {
  for (const file of ['index.ts', 'lib/llm.ts', 'routes/serp_gen.ts', 'routes/llms_gen.ts', 'routes/schema_gen.ts']) {
    const content = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.ok(!content.includes('@cf/meta/llama-3.1-8b-instruct'), file);
    assert.ok(content.includes('@cf/meta/llama-3.3-70b-instruct-fp8-fast'), file);
  }
  let calls = 0;
  const response = await worker.fetch(new Request(origin + '/api/llm-test'), {
    AI: {
      run: async (model) => {
        assert.equal(model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
        calls += 1;
        return { response: calls === 1 ? { ok: true } : ['team collaboration'] };
      },
    },
  }, {});
  const result = await response.json();
  assert.equal(result.cf_ai.ok, true);
  assert.equal(result.geo_query_test.ok, true);
  assert.equal(calls, 2);
});

for (const [path, body] of [
  ['/api/serp-gen', { title: 'GeoScore', description: 'Website audit tool' }],
  ['/api/llms-gen', { domain: 'example.com' }],
  ['/api/schema-gen', { domain: 'example.com', businessName: 'Example' }],
]) {
  test(`generates ${path} with the supported AI model`, async () => {
    const response = await worker.fetch(new Request(origin + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), {
      AI: {
        run: async (model, options) => {
          assert.equal(model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
          if (options.stream) {
            return new ReadableStream({ start(controller) {
              controller.enqueue(new TextEncoder().encode('data: {"response":"Generated"}\n\n'));
              controller.close();
            } });
          }
          return { response: { title: 'GeoScore', description: 'Website audit tool' } };
        },
      },
    }, {});
    assert.equal(response.status, 200);
    assert.ok(await response.text());
  });
}

test('returns health checks for local D1 and KV', async () => {
  const response = await worker.fetch(new Request(origin + '/api/health'), {
    DB: { prepare: () => ({ run: async () => ({}) }) },
    AUDIT_KV: { get: async () => null },
    BUDGET_KV: { get: async () => null },
  }, {});
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).checks, { d1: 'ok', kv: 'ok', budget_kv: 'ok' });
});

test('streams cached audits without proxy buffering or rate-limit writes', async () => {
  const audit = { id: 'cached-audit-123', domain: 'example.com', modules: {}, overall_score: 75 };
  const env = {
    AUDIT_KV: { get: async () => audit.id },
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ full_json: JSON.stringify(audit) }) }) }) },
  };
  const response = await worker.fetch(new Request(origin + '/api/audit/example.com'), env, {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /^text\/event-stream/);
  assert.equal(response.headers.get('Cache-Control'), 'no-cache, no-transform');
  assert.equal(response.headers.get('X-Accel-Buffering'), 'no');
  const events = await response.text();
  assert.match(events, /event: section/);
  assert.ok(events.includes(`event: complete\ndata: ${JSON.stringify(audit)}`));
});

test('generates embed links pointing to this deployment', async () => {
  const response = await worker.fetch(new Request(origin + '/embed.js?domain=example.com'), {}, {});
  assert.equal(response.status, 200);
  const script = await response.text();
  assert.ok(script.includes(origin + '/?d='));
  assert.ok(!script.includes('geoscoreapp.pages.dev'));
});

test('Wikipedia fallback computes visibility without a temporal dead zone error', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    const data = calls === 1
      ? { AbstractText: '', AbstractURL: '', AbstractSource: '', Heading: '', Type: '' }
      : ['Example', ['Example'], ['A software company'], []];
    return Response.json(data);
  });
  const response = await worker.fetch(new Request(origin + '/api/geo-probe', {
    method: 'POST',
    body: JSON.stringify({ domain: 'example.com', businessName: 'Example' }),
    headers: { 'Content-Type': 'application/json' },
  }), {}, {});
  const result = await response.json();
  assert.equal(result.has_knowledge_panel, true);
  assert.equal(result.knowledge_source, 'Wikipedia');
  assert.ok(result.visibility_score >= 30 && result.visibility_score <= 100);
});
