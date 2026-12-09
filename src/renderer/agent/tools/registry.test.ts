import { describe, it, expect } from "vitest";
import {
  getToolDefinitions,
  getToolDefinition,
  getToolDisplay,
} from "./registry";

describe("v2 display-only tools registry", () => {
  it("returns display definitions for main-process engine tools", () => {
    const defs = getToolDefinitions();
    expect(defs.length).toBeGreaterThan(0);
    for (const def of defs) {
      expect(def.id).toBeTruthy();
      expect(Array.isArray(def.displayToolIds)).toBe(true);
      expect(typeof def.Display).toBe("function");
    }
  });

  it("maps exec, native/fallback search, fetch, and guided helpers", () => {
    expect(getToolDefinition("exec")?.id).toBe("exec");
    expect(getToolDefinition("web_search")?.id).toBe("web-search");
    expect(getToolDefinition("google_search")?.id).toBe("web-search");
    expect(getToolDefinition("web_search_20250305")?.id).toBe("web-search");
    expect(getToolDefinition("web_fetch")?.id).toBe("fetch");
    expect(getToolDefinition("read_file")?.id).toBe("read-file");
    expect(getToolDefinition("write_file")?.id).toBe("write-file");
    expect(getToolDefinition("search_transcript")?.id).toBe("search-transcript");
    expect(getToolDefinition("unknown_tool_xyz")).toBeUndefined();
  });

  it("returns Display component for known tool names", () => {
    expect(typeof getToolDisplay("exec")).toBe("function");
    expect(typeof getToolDisplay("web_search")).toBe("function");
    expect(getToolDisplay("unknown_tool_xyz")).toBeUndefined();
  });
});
