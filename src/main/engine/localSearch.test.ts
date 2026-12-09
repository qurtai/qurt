// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { executeLocalWebSearch, parseDuckDuckGoHtml } from "./localSearch";

describe("localSearch", () => {
  it("parses DuckDuckGo HTML results and unwraps uddg redirect URLs", () => {
    const html = `
      <div class="result">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs">Example &amp; Docs</a>
        <a class="result__snippet">Read the <b>full</b> documentation here.</a>
      </div>
      <div class="result">
        <a class="result__a" href="https://openai.com/api">OpenAI API</a>
        <div class="result__snippet">Official API docs.</div>
      </div>
    `;

    const results = parseDuckDuckGoHtml(html);
    expect(results).toEqual([
      {
        title: "Example & Docs",
        url: "https://example.com/docs",
        snippet: "Read the full documentation here.",
      },
      {
        title: "OpenAI API",
        url: "https://openai.com/api",
        snippet: "Official API docs.",
      },
    ]);
  });

  it("executes search via injected fetch and returns empty array for blank query", async () => {
    expect(await executeLocalWebSearch("   ")).toEqual([]);

    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        `<a class="result__a" href="https://qurt.ai">Qurt</a><span class="result__snippet">Nice desktop harness</span>`,
    }) as unknown as typeof fetch;

    const results = await executeLocalWebSearch("qurt harness", fakeFetch);
    expect(results).toHaveLength(1);
    expect(results[0].url).toBe("https://qurt.ai/");
  });
});
