export interface OnPageSeoResult {
  score: number;
  issues: string[];
  headings: HeadingResult;
  links: LinkResult;
  images: ImageResult;
  content: ContentResult;
  page_speed: PageSpeedResult | null;
  seo_signals: SeoSignals;
}

export interface SeoSignals {
  title_length: number;
  title_status: 'optimal' | 'short' | 'long' | 'missing';
  meta_description_length: number;
  meta_description_status: 'optimal' | 'short' | 'long' | 'missing';
  canonical_url: string | null;
  canonical_status: 'self' | 'cross-domain' | 'relative' | 'missing';
  robots_directives: {
    noindex: boolean;
    nofollow: boolean;
    noarchive: boolean;
    nosnippet: boolean;
  };
  duplicate_meta_tags: {
    titles: number;
    descriptions: number;
    canonicals: number;
  };
  text_to_html_ratio_pct: number;
  link_anchor_quality: {
    generic_anchors: number;
    empty_anchors: number;
    total_checked: number;
  };
  keyword_analysis: {
    primary_keyword: string | null;
    alignment_score: number;
    in_title: boolean;
    in_meta_description: boolean;
    in_h1: boolean;
    in_h2: boolean;
    top_keywords: Array<{ word: string; count: number; density_pct: number }>;
  };
  semantic_landmarks: {
    main: boolean;
    article: boolean;
    nav: boolean;
    header: boolean;
    footer: boolean;
  };
  empty_headings: number;
}

interface HeadingResult {
  h1: number; h2: number; h3: number; h4_plus: number;
  h1_texts: string[];
  skipped_level: boolean;
}

interface LinkResult {
  internal: number; external: number; nofollow: number; total: number;
}

interface ImageResult {
  total: number; missing_alt: number; missing_dimensions: number;
  lazy_loaded: number; modern_format: number; responsive: number;
}

interface ContentResult {
  word_count: number; reading_time_min: number; paragraph_count: number;
  has_faq: boolean; has_table: boolean; has_video: boolean;
}

export interface PageSpeedResult {
  performance: number;
  accessibility: number;
  lcp_s: number | null;
  cls: number | null;
  fcp_s: number | null;
  ttfb_s: number | null;
  tbt_ms: number | null;
  opportunities: string[];
}

const EMPTY: OnPageSeoResult = {
  score: 0, issues: ['Failed to fetch page'],
  headings: { h1: 0, h2: 0, h3: 0, h4_plus: 0, h1_texts: [], skipped_level: false },
  links: { internal: 0, external: 0, nofollow: 0, total: 0 },
  images: { total: 0, missing_alt: 0, missing_dimensions: 0, lazy_loaded: 0, modern_format: 0, responsive: 0 },
  content: { word_count: 0, reading_time_min: 0, paragraph_count: 0, has_faq: false, has_table: false, has_video: false },
  page_speed: null,
  seo_signals: {
    title_length: 0, title_status: 'missing',
    meta_description_length: 0, meta_description_status: 'missing',
    canonical_url: null, canonical_status: 'missing',
    robots_directives: { noindex: false, nofollow: false, noarchive: false, nosnippet: false },
    duplicate_meta_tags: { titles: 0, descriptions: 0, canonicals: 0 },
    text_to_html_ratio_pct: 0,
    link_anchor_quality: { generic_anchors: 0, empty_anchors: 0, total_checked: 0 },
    keyword_analysis: { primary_keyword: null, alignment_score: 0, in_title: false, in_meta_description: false, in_h1: false, in_h2: false, top_keywords: [] },
    semantic_landmarks: { main: false, article: false, nav: false, header: false, footer: false },
    empty_headings: 0,
  },
};

const STOP_WORDS = new Set([
  'about','after','again','all','also','and','any','are','because','been','before',
  'being','between','both','but','can','could','did','does','doing','done','down',
  'during','each','even','every','few','for','from','further','get','got','had',
  'has','have','having','her','here','hers','herself','him','himself','his','how',
  'into','its','itself','just','know','like','make','many','more','most','much',
  'must','need','new','not','now','off','often','once','one','only','other','our',
  'ours','ourselves','out','over','own','page','same','see','she','should','since',
  'some','such','take','than','that','the','their','theirs','them','themselves',
  'then','there','these','they','this','those','through','time','too','under',
  'until','use','used','using','very','want','was','way','well','were','what',
  'when','where','which','while','who','whom','why','will','with','would','you',
  'your','yours','yourself','yourselves','home','menu','skip','content','copyright',
  'privacy','policy','terms','cookie','cookies','all','rights','reserved','click',
  'read','learn','more','view','sign','login','search','contact','submit',
]);

const GENERIC_ANCHORS = new Set([
  'click here', 'here', 'read more', 'learn more', 'more', 'link', 'view more',
  'see more', 'details', 'info', 'website', 'page', 'this', 'go', 'continue',
]);

export async function runOnPageSeo(domain: string, html: string): Promise<OnPageSeoResult> {
  const issues: string[] = [];

  if (!html) return EMPTY;

  // ── Heading hierarchy ─────────────────────────────────────────────────────
  const h1raw = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)];
  const h1count = h1raw.length;
  const h2count = (html.match(/<h2[^>]*>/gi) ?? []).length;
  const h3count = (html.match(/<h3[^>]*>/gi) ?? []).length;
  const h4plus  = (html.match(/<h[456][^>]*>/gi) ?? []).length;
  const h1texts = h1raw.map(m => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)).filter(Boolean);
  const skipped_level = h1count > 0 && h2count === 0 && h3count > 0;

  // H1 count is reported by technical_seo (check + issue) — only flag structural problems here.
  if (h2count === 0) issues.push('No H2 subheadings — page has no content structure');
  if (skipped_level) issues.push('Heading hierarchy skips H2 (H1→H3) — breaks document outline');

  // ── Link analysis ─────────────────────────────────────────────────────────
  let internal = 0, external = 0, nofollow = 0;
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"']+)["'][^>]*>/gi)) {
    const href = m[1].trim();
    const tag  = m[0];
    if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) continue;
    if (/^https?:\/\//i.test(href) && !href.toLowerCase().includes(domain.toLowerCase())) external++;
    else internal++;
    if (/rel=["'][^"']*nofollow/i.test(tag)) nofollow++;
  }
  if (internal < 3) issues.push(`Only ${internal} internal links — strengthen internal linking for crawlability`);
  if (external > 0 && nofollow / external > 0.8) issues.push('Most external links are nofollowed — consider passing link equity to trusted resources');

  // ── Image audit ──────────────────────────────────────────────────────────
  const imgTags = [...html.matchAll(/<img\s[^>]*>/gi)].map(m => m[0]);
  const totalImgs = imgTags.length;
  let missingAlt = 0, missingDims = 0, lazyLoaded = 0, modernFmt = 0, responsive = 0;
  for (const tag of imgTags) {
    // Only flag images with NO alt attribute at all.
    // alt="" is the correct WCAG treatment for decorative images — do not count as missing.
    if (!/alt=/i.test(tag)) missingAlt++;
    if (!/width=/i.test(tag) || !/height=/i.test(tag)) missingDims++;
    if (/loading=["']lazy["']/i.test(tag)) lazyLoaded++;
    if (/\.(webp|avif)/i.test(tag) || /type=["']image\/(webp|avif)/i.test(tag)) modernFmt++;
    if (/srcset=/i.test(tag)) responsive++;
  }
  // Alt text issues are reported by accessibility (WCAG 1.1.1) and technical_seo — no duplicate here.
  if (totalImgs > 5 && missingDims > totalImgs * 0.4) issues.push(`${missingDims} images missing width/height attributes — causes Cumulative Layout Shift`);
  if (totalImgs > 4 && lazyLoaded < Math.floor(totalImgs * 0.5)) issues.push('Most images not lazy-loaded — hurts page load speed below the fold');
  if (totalImgs > 0 && modernFmt === 0) issues.push('No WebP/AVIF images detected — modern formats save 25-35% bandwidth');

  // ── Content depth ─────────────────────────────────────────────────────────
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const wordCount = stripped.split(/\s+/).filter(w => w.length > 2).length;
  const readingTime = Math.max(1, Math.round(wordCount / 238));
  const paragraphs = (html.match(/<p[^>]*>/gi) ?? []).length;
  const hasFaq    = /faq|frequently.asked|q&a|question.*answer/i.test(html);
  const hasTable  = /<table[^>]*>/i.test(html);
  const hasVideo  = /<video[^>]*>|youtube\.com\/embed|vimeo\.com\/video|loom\.com\/embed/i.test(html);

  // Word count / thin content is reported by content_quality — no duplicate here.
  // FAQ schema gap is reported by schema_audit — no duplicate here.

  const page_speed: PageSpeedResult | null = null;

  // ── Advanced On-Page SEO Signals ──────────────────────────────────────────
  const titleMatches = [...html.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)];
  const titleText = (titleMatches[0]?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const titleLen = titleText.length;
  const title_status: SeoSignals['title_status'] =
    titleLen === 0 ? 'missing' : titleLen < 30 ? 'short' : titleLen > 60 ? 'long' : 'optimal';

  const descMatches = [
    ...html.matchAll(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/gi),
    ...html.matchAll(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/gi),
  ];
  const metaDesc = (descMatches[0]?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const metaLen = metaDesc.length;
  const meta_description_status: SeoSignals['meta_description_status'] =
    metaLen === 0 ? 'missing' : metaLen < 100 ? 'short' : metaLen > 160 ? 'long' : 'optimal';

  const canonMatches = [
    ...html.matchAll(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/gi),
    ...html.matchAll(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["'][^>]*>/gi),
  ];
  const canonical_url = canonMatches[0]?.[1]?.trim() ?? null;
  let canonical_status: SeoSignals['canonical_status'] = 'missing';
  if (canonical_url) {
    if (/^https?:\/\//i.test(canonical_url)) {
      try {
        const canonHost = new URL(canonical_url).hostname.toLowerCase().replace(/^www\./, '');
        const cleanHost = domain.toLowerCase().replace(/^www\./, '');
        canonical_status = (canonHost === cleanHost || canonHost.endsWith('.' + cleanHost)) ? 'self' : 'cross-domain';
      } catch {
        canonical_status = 'relative';
      }
    } else {
      canonical_status = 'relative';
    }
  }
  if (canonical_status === 'cross-domain') {
    issues.push(`Cross-domain canonical points to ${canonical_url} — search engines may de-index this page`);
  }

  const duplicate_meta_tags = {
    titles: titleMatches.length,
    descriptions: Math.max(
      (html.match(/<meta[^>]+name=["']description["']/gi) ?? []).length,
      0
    ),
    canonicals: (html.match(/<link[^>]+rel=["']canonical["']/gi) ?? []).length,
  };
  if (duplicate_meta_tags.titles > 1) issues.push(`Multiple <title> tags (${duplicate_meta_tags.titles}) — keep exactly one`);
  if (duplicate_meta_tags.descriptions > 1) issues.push(`Multiple meta description tags (${duplicate_meta_tags.descriptions}) — keep exactly one`);
  if (duplicate_meta_tags.canonicals > 1) issues.push(`Multiple canonical link tags (${duplicate_meta_tags.canonicals}) — keep exactly one`);

  const robotsMetaRaw = (html.match(/<meta[^>]+name=["']robots["'][^>]*content=["']([^"']+)["']/gi) ?? [])
    .join(' ').toLowerCase();
  const robots_directives = {
    noindex: robotsMetaRaw.includes('noindex'),
    nofollow: robotsMetaRaw.includes('nofollow'),
    noarchive: robotsMetaRaw.includes('noarchive'),
    nosnippet: robotsMetaRaw.includes('nosnippet'),
  };

  // Text-to-HTML ratio
  const text_to_html_ratio_pct = html.length > 0
    ? Math.min(100, Math.round((stripped.length / html.length) * 1000) / 10)
    : 0;
  if (wordCount >= 50 && text_to_html_ratio_pct < 10) {
    issues.push(`Low text-to-HTML ratio (${text_to_html_ratio_pct}%) — heavy markup/inline code relative to visible content`);
  }

  // Anchor text quality
  let generic_anchors = 0, empty_anchors = 0, total_checked = 0;
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;
    total_checked++;
    const anchorText = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const hasImgAlt = /<img[^>]+alt=["'][^"']+["']/i.test(m[2]);
    const hasAria = /aria-label=["'][^"']+["']/i.test(m[0]);
    if (!anchorText && !hasImgAlt && !hasAria) empty_anchors++;
    else if (GENERIC_ANCHORS.has(anchorText)) generic_anchors++;
  }
  if (generic_anchors >= 3) {
    issues.push(`${generic_anchors} generic link anchors ("click here", "read more") — use descriptive keyword-rich anchor text`);
  }
  if (empty_anchors >= 2) {
    issues.push(`${empty_anchors} empty links without anchor text or aria-label — hurts crawlability and accessibility`);
  }

  // Empty headings check
  const empty_headings = [...html.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi)]
    .filter(m => m[1].replace(/<[^>]+>/g, '').trim().length === 0).length;
  if (empty_headings > 0) {
    issues.push(`${empty_headings} empty heading tag${empty_headings > 1 ? 's' : ''} found — remove or add descriptive text`);
  }

  // Keyword density & placement alignment
  const wordFreq = new Map<string, number>();
  const rawWords = stripped.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
  for (const w of rawWords) {
    wordFreq.set(w, (wordFreq.get(w) ?? 0) + 1);
  }
  const top_keywords = [...wordFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word, count]) => ({
      word,
      count,
      density_pct: rawWords.length > 0 ? Math.round((count / rawWords.length) * 1000) / 10 : 0,
    }));

  const primary_keyword = top_keywords[0]?.word ?? null;
  const h2Texts = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map(m => m[1].replace(/<[^>]+>/g, ' ').trim().toLowerCase())
    .join(' ');
  const h1Joined = h1texts.join(' ').toLowerCase();
  const in_title = !!(primary_keyword && titleText.toLowerCase().includes(primary_keyword));
  const in_meta_description = !!(primary_keyword && metaDesc.toLowerCase().includes(primary_keyword));
  const in_h1 = !!(primary_keyword && h1Joined.includes(primary_keyword));
  const in_h2 = !!(primary_keyword && h2Texts.includes(primary_keyword));
  const alignmentChecks = [in_title, in_meta_description, in_h1, in_h2];
  const alignment_score = primary_keyword
    ? Math.round((alignmentChecks.filter(Boolean).length / alignmentChecks.length) * 100)
    : 0;
  if (primary_keyword && wordCount >= 100 && alignment_score < 50) {
    issues.push(`Primary topic "${primary_keyword}" has low placement alignment (${alignment_score}%) across Title, Meta, H1, and H2`);
  }

  // Semantic HTML5 landmarks
  const semantic_landmarks = {
    main: /<main[\s>]/i.test(html),
    article: /<article[\s>]/i.test(html),
    nav: /<nav[\s>]/i.test(html),
    header: /<header[\s>]/i.test(html),
    footer: /<footer[\s>]/i.test(html),
  };

  const seo_signals: SeoSignals = {
    title_length: titleLen,
    title_status,
    meta_description_length: metaLen,
    meta_description_status,
    canonical_url,
    canonical_status,
    robots_directives,
    duplicate_meta_tags,
    text_to_html_ratio_pct,
    link_anchor_quality: { generic_anchors, empty_anchors, total_checked },
    keyword_analysis: {
      primary_keyword,
      alignment_score,
      in_title,
      in_meta_description,
      in_h1,
      in_h2,
      top_keywords,
    },
    semantic_landmarks,
    empty_headings,
  };

  // ── Score ─────────────────────────────────────────────────────────────────
  // Checks mirror the issues flagged above so the score and issues are consistent
  const checks = [
    h1count === 1,                                         // single H1
    h2count >= 2,                                          // content structure
    !skipped_level,                                        // heading order
    missingAlt === 0,                                      // image accessibility
    wordCount >= 600,                                      // full content depth
    internal >= 3,                                         // internal linking
    hasFaq,                                                // FAQ / Q&A section
    totalImgs === 0 || modernFmt > 0,                      // modern image formats
    totalImgs === 0 || missingDims < totalImgs * 0.5,      // image dimensions
    duplicate_meta_tags.titles <= 1 && duplicate_meta_tags.descriptions <= 1, // unique meta tags
    canonical_status !== 'cross-domain',                   // valid canonical
    semantic_landmarks.main,                               // semantic <main> landmark
  ];
  const score = Math.round(checks.filter(Boolean).length / checks.length * 100);

  return {
    score, issues,
    headings: { h1: h1count, h2: h2count, h3: h3count, h4_plus: h4plus, h1_texts: h1texts, skipped_level },
    links: { internal, external, nofollow, total: internal + external },
    images: { total: totalImgs, missing_alt: missingAlt, missing_dimensions: missingDims, lazy_loaded: lazyLoaded, modern_format: modernFmt, responsive },
    content: { word_count: wordCount, reading_time_min: readingTime, paragraph_count: paragraphs, has_faq: hasFaq, has_table: hasTable, has_video: hasVideo },
    page_speed,
    seo_signals,
  };
}
