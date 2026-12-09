export interface LocalSearchResult {
  title: string;
  url: string;
  snippet: string;
}

const MAX_RESULTS = 8;
const SEARCH_TIMEOUT_MS = 10_000;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function unwrapDuckDuckGoUrl(rawHref: string): string {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return "";
  try {
    const url = decoded.startsWith("//")
      ? new URL(`https:${decoded}`)
      : decoded.startsWith("http")
        ? new URL(decoded)
        : new URL(`https://duckduckgo.com${decoded}`);
    const uddg = url.searchParams.get("uddg");
    if (uddg) return uddg;
    return url.toString();
  } catch {
    return decoded;
  }
}

export function parseDuckDuckGoHtml(html: string): LocalSearchResult[] {
  const results: LocalSearchResult[] = [];
  const linkRe =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe =
    /<(?:a|div|span)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/gi;

  const links: Array<{ url: string; title: string; index: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(html)) !== null) {
    const url = unwrapDuckDuckGoUrl(match[1]);
    const title = stripTags(match[2]);
    if (url && title) {
      links.push({ url, title, index: match.index });
    }
  }

  const snippets: Array<{ text: string; index: number }> = [];
  while ((match = snippetRe.exec(html)) !== null) {
    snippets.push({ text: stripTags(match[1]), index: match.index });
  }

  for (let i = 0; i < links.length && results.length < MAX_RESULTS; i++) {
    const current = links[i];
    const nextIndex = links[i + 1]?.index ?? html.length;
    const matchedSnippet = snippets.find(
      (s) => s.index > current.index && s.index < nextIndex,
    );
    results.push({
      title: current.title,
      url: current.url,
      snippet: matchedSnippet?.text ?? "",
    });
  }

  return results;
}

/**
 * Built-in zero-config web search fallback used only when a model provider
 * (e.g. local Ollama/LM Studio, OpenRouter, Moonshot) lacks native web search.
 */
export async function executeLocalWebSearch(
  query: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LocalSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`;
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; Qurt/2.0)",
        accept: "text/html",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Web search failed (HTTP ${response.status}).`);
    }
    const html = await response.text();
    return parseDuckDuckGoHtml(html);
  } finally {
    clearTimeout(timer);
  }
}
