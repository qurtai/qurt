import { SearchIcon } from "lucide-react";
import type { ToolDefinition } from "../types";
import { WebSearchToolDisplay } from "./display";

function getSearchQuery(input: unknown): string {
  if (input == null || typeof input !== "object") return "";
  const o = input as Record<string, unknown>;
  if (typeof o.query === "string" && o.query.trim()) return o.query.trim();
  return "";
}

export const webSearchTool: ToolDefinition = {
  id: "web-search",
  description: "Search the web for live or recent information.",
  displayToolIds: [
    "web_search",
    "google_search",
    "web_search_20250305",
    "webSearch",
  ],
  stepIcon: SearchIcon,
  getStepLabel: (input) => {
    const query = getSearchQuery(input);
    return query ? `Searching for ${query}` : "Searching the web";
  },
  Display: WebSearchToolDisplay,
};
