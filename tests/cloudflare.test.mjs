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

test('generates a valid multi-page PDF report from audit data', async () => {
  await import('../frontend/pdf-report.js');
  const buildSeoPdfBytes = globalThis.buildSeoPdfBytes;
  assert.equal(typeof buildSeoPdfBytes, 'function');

  const sampleAudit = {
    domain: 'example.com',
    overall_score: 82,
    seo_score: 86,
    geo_score: 77,
    aeo_score: 65,
    modules: {
      technical_seo: {
        status: 'ok',
        data: {
          score: 88,
          issues: ['No RSS feed detected'],
          page_meta: { title: 'Example Domain — Modern Cloud Platform', description: 'Build and deploy fast web apps with Example Domain.', canonical_url: 'https://example.com/' },
        },
      },
      on_page_seo: {
        status: 'ok',
        data: {
          score: 84,
          issues: ['Add more internal links'],
          headings: { h1: 1, h2: 4, h3: 2, h4_plus: 0, h1_texts: ['Example Domain'], skipped_level: false },
          links: { internal: 5, external: 2, nofollow: 0, total: 7 },
          content: { word_count: 850, reading_time_min: 4, paragraph_count: 10, has_faq: true, has_table: false, has_video: false },
          seo_signals: {
            title_length: 39,
            title_status: 'optimal',
            meta_description_length: 51,
            meta_description_status: 'short',
            canonical_url: 'https://example.com/',
            canonical_status: 'self',
            robots_directives: { noindex: false, nofollow: false, noarchive: false, nosnippet: false },
            duplicate_meta_tags: { titles: 1, descriptions: 1, canonicals: 1 },
            text_to_html_ratio_pct: 22.5,
            link_anchor_quality: { generic_anchors: 0, empty_anchors: 0, total_checked: 7 },
            keyword_analysis: {
              primary_keyword: 'cloud',
              alignment_score: 75,
              in_title: true,
              in_meta_description: false,
              in_h1: true,
              in_h2: true,
              top_keywords: [{ word: 'cloud', count: 8, density_pct: 2.1 }],
            },
            semantic_landmarks: { main: true, article: false, nav: true, header: true, footer: true },
            empty_headings: 0,
          },
        },
      },
      recommendations: {
        status: 'ok',
        data: Array.from({ length: 12 }, (_, idx) => ({
          template_id: `rec_${idx}`,
          title: `Recommendation ${idx + 1}`,
          what_to_do: 'Implement structured data and improve internal linking across key landing pages.',
          impact: 8,
          effort: 3,
        })),
      },
    },
  };

  const bytes = buildSeoPdfBytes(sampleAudit);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 1500);
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.ok(text.includes('example.com'));
  assert.ok(text.includes('SEO Deep-Dive Highlights'));
  assert.ok(text.includes('Page 2 of'));
});
