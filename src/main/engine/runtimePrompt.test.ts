// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildRuntimePrompt } from "./runtimePrompt";

describe("runtimePrompt", () => {
  it("stays concise (~200 words) in freehand mode and describes key runtime paths", () => {
    const prompt = buildRuntimePrompt({
      harnessMode: "freehand",
      workspaceRoot: "/tmp/project",
      contextPath: "/tmp/project/.qurt/runs/run-1/context.md",
      transcriptPath: "/tmp/project/.qurt/runs/run-1/transcript.jsonl",
      hasNativeWebSearch: true,
      today: "2026-12-09",
      platform: "win32",
    });

    const words = prompt.trim().split(/\s+/).length;
    expect(words).toBeLessThanOrEqual(240);
    expect(prompt).toContain("context.md");
    expect(prompt).toContain("transcript.jsonl");
    expect(prompt).toContain("[meter: ...]");
    expect(prompt).toContain("powershell.exe");
    expect(prompt).not.toContain("Guided helpers");
  });

  it("includes guided helper note when harnessMode is guided", () => {
    const prompt = buildRuntimePrompt({
      harnessMode: "guided",
      workspaceRoot: "/tmp/project",
      contextPath: "/tmp/project/.qurt/runs/run-1/context.md",
      transcriptPath: "/tmp/project/.qurt/runs/run-1/transcript.jsonl",
      hasNativeWebSearch: false,
      platform: "darwin",
    });

    expect(prompt).toContain("Guided helpers");
    expect(prompt).toContain("search_transcript");
    expect(prompt).toContain("web_search");
  });
});
