import { createElement } from "react";
import { FilePenIcon, HistoryIcon } from "lucide-react";
import { ToolOutput } from "@/components/ai-elements/tool";
import type { ToolDefinition, ToolDisplayProps } from "./types";
import { fetchTool } from "./fetch";
import { readFileTool } from "./read-file";
import { terminalTool } from "./terminal";
import { webSearchTool } from "./web-search";

function GenericToolDisplay({ output, errorText }: ToolDisplayProps) {
  return createElement(ToolOutput, { output, errorText });
}

const writeFileTool: ToolDefinition = {
  id: "write-file",
  description: "Write a file inside the workspace.",
  displayToolIds: ["write_file"],
  stepIcon: FilePenIcon,
  getStepLabel: (input) => {
    if (input && typeof input === "object" && "path" in input) {
      const p = (input as { path?: string }).path;
      if (typeof p === "string" && p.trim()) return `Writing ${p.trim()}`;
    }
    return "Writing file";
  },
  Display: GenericToolDisplay,
};

const searchTranscriptTool: ToolDefinition = {
  id: "search-transcript",
  description: "Search earlier steps in the run log.",
  displayToolIds: ["search_transcript"],
  stepIcon: HistoryIcon,
  getStepLabel: (input) => {
    if (input && typeof input === "object" && "query" in input) {
      const q = (input as { query?: string }).query;
      if (typeof q === "string" && q.trim()) return `Searching history: ${q.trim()}`;
    }
    return "Searching run history";
  },
  Display: GenericToolDisplay,
};

const definitions: ToolDefinition[] = [
  terminalTool,
  webSearchTool,
  fetchTool,
  readFileTool,
  writeFileTool,
  searchTranscriptTool,
];

const byDisplayId = new Map<string, ToolDefinition>();
for (const def of definitions) {
  for (const id of def.displayToolIds) {
    byDisplayId.set(id, def);
  }
}

export function getToolDefinitions(): ToolDefinition[] {
  return definitions;
}

export function getToolDefinition(toolName: string): ToolDefinition | undefined {
  return byDisplayId.get(toolName);
}

export function getToolDisplay(toolName: string) {
  return byDisplayId.get(toolName)?.Display;
}
