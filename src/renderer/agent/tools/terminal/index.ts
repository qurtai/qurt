import { TerminalIcon } from "lucide-react";
import type { ToolDefinition } from "../types";
import { TerminalToolDisplay } from "./display";

function getStepLabel(input: unknown): string {
  if (input != null && typeof input === "object") {
    const o = input as { description?: string; command?: string | string[] };
    if (typeof o.description === "string" && o.description.trim()) {
      return o.description.trim();
    }
    if (typeof o.command === "string" && o.command.trim()) {
      const cmd = o.command.trim();
      return cmd.length > 64 ? `${cmd.slice(0, 61)}...` : cmd;
    }
    if (Array.isArray(o.command) && o.command.length > 0) {
      return o.command.slice(0, 3).join(" ");
    }
  }
  return "Run workspace command";
}

export const terminalTool: ToolDefinition = {
  id: "exec",
  description: "Run a workspace-scoped shell command or script.",
  displayToolIds: ["exec"],
  stepIcon: TerminalIcon,
  getStepLabel,
  Display: TerminalToolDisplay,
};
