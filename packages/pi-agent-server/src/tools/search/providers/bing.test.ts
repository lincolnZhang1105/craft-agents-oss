import { describe, expect, it } from 'bun:test';
import { BingSearchProvider, extractResultsFromBingHtml } from './bing.ts';

const BING_PAGE = `
<html><body>
  <li class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=a1${Buffer.from(
    'https://example.com/docs',
  ).toString('base64')}&ntb=1">Example Docs</a></h2><p>The documentation for example.</p></li>
  <li class="b_algo"><h2><a href="https://news.example.org/story">Example News</a></h2><p>A story about it.</p></li>
  <li class="b_algo"><h2><a href="https://www.bing.com/search?q=related">Related search</a></h2><p>ignored</p></li>
  <li class="b_algo"><h2><a href="javascript:void(0)">No link</a></h2><p>ignored</p></li>
  <li class="b_algo"><h2><a href="https://news.example.org/story">Duplicate</a></h2><p>second copy</p></li>
</body></html>`;

describe('extractResultsFromBingHtml', () => {
  it('reads titles, real URLs and snippets, skipping Bing pages and duplicates', () => {
    expect(extractResultsFromBingHtml(BING_PAGE, 10)).toEqual([
      { title: 'Example Docs', url: 'https://example.com/docs', description: 'The documentation for example.' },
      { title: 'Example News', url: 'https://news.example.org/story', description: 'A story about it.' },
    ]);
  });

  it('stops at the requested count', () => {
    expect(extractResultsFromBingHtml(BING_PAGE, 1)).toHaveLength(1);
  });

  it('returns nothing for a page without result blocks', () => {
    expect(extractResultsFromBingHtml('<html><body>captcha</body></html>', 5)).toEqual([]);
  });
});

describe('BingSearchProvider', () => {
  it('is named Bing', () => {
    expect(new BingSearchProvider().name).toBe('Bing');
  });
});
