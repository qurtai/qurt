import { FileTextIcon } from "lucide-react";
import type { ToolDefinition } from "../types";
import { ReadFileToolDisplay } from "./display";

function getStepLabel(input: unknown): string {
  if (input != null && typeof input === "object" && "path" in input) {
    const p = (input as { path?: string }).path;
    if (typeof p === "string" && p.trim()) {
      const display = p.length > 50 ? `...${p.slice(-47)}` : p;
      return `Reading ${display}`;
    }
  }
  return "Reading file";
}

export const readFileTool: ToolDefinition = {
  id: "read-file",
  description: "Read a file inside the workspace.",
  displayToolIds: ["read_file"],
  stepIcon: FileTextIcon,
  getStepLabel,
  Display: ReadFileToolDisplay,
};
