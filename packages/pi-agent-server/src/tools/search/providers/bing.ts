/**
 * Bing web search — the fallback used for MoLink connections.
 *
 * DuckDuckGo is unreachable from inside mainland China, where MoLink users are, so the
 * general web search tool timed out on every query. Bing's plain HTML search page is
 * reachable there and needs no API key, so it carries the searches that would otherwise
 * fall through to DuckDuckGo. The credential of the connection never leaves the process:
 * the request is a public page fetch with a browser user agent and nothing else.
 *
 * Bing serves results as `<li class="b_algo">` blocks, each with an `<h2><a>` title link
 * and a `<p>` snippet. When the page comes back with no such block (a captcha, a consent
 * wall, an empty page), this throws so the caller can fall back to DuckDuckGo.
 */

import { parse as parseHtml, type HTMLElement } from 'node-html-parser';
import type { WebSearchProvider, WebSearchResult } from '../types.ts';

const SEARCH_URL = 'https://www.bing.com/search';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
} as const;

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Bing wraps result links through its own redirect (`bing.com/ck/a?...&u=a1<base64>`).
 * The target is recoverable from the `u` parameter; anything else is taken as-is when it
 * is already an absolute http(s) URL.
 */
function unwrapBingHref(href: string): string | null {
  if (!href) return null;

  let parsed: URL;
  try {
    parsed = new URL(href, SEARCH_URL);
  } catch {
    return null;
  }

  const wrapped = parsed.searchParams.get('u');
  if (parsed.hostname.endsWith('bing.com') && wrapped && wrapped.startsWith('a1')) {
    try {
      const decoded = Buffer.from(wrapped.slice(2), 'base64').toString('utf8');
      parsed = new URL(decoded);
    } catch {
      return null;
    }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  // Bing's own pages (related searches, images, pagination) are not results.
  if (parsed.hostname === 'bing.com' || parsed.hostname.endsWith('.bing.com')) return null;
  return parsed.toString();
}

/** Pulls up to `count` results out of a Bing search results page. Exported for tests. */
export function extractResultsFromBingHtml(html: string, count: number): WebSearchResult[] {
  const root = parseHtml(html);
  const results: WebSearchResult[] = [];
  const seenUrls = new Set<string>();

  for (const block of root.querySelectorAll('li.b_algo')) {
    if (results.length >= count) break;

    const link = block.querySelector('h2 a');
    const url = unwrapBingHref(link?.getAttribute('href') ?? '');
    if (!url || seenUrls.has(url)) continue;

    const title = normalizeWhitespace(link?.textContent ?? '');
    if (!title) continue;

    seenUrls.add(url);
    results.push({
      title,
      url,
      description: snippetOf(block),
    });
  }

  return results;
}

function snippetOf(block: HTMLElement): string {
  const caption = block.querySelector('p');
  return normalizeWhitespace(caption?.textContent ?? '').slice(0, 280);
}

export class BingSearchProvider implements WebSearchProvider {
  name = 'Bing';

  async search(query: string, count: number): Promise<WebSearchResult[]> {
    const url = `${SEARCH_URL}?q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`Bing returned HTTP ${response.status}`);
    }

    const results = extractResultsFromBingHtml(await response.text(), count);
    if (results.length === 0) {
      throw new Error('No results parsed from Bing');
    }
    return results;
  }
}
