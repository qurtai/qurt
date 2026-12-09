import type { LucideIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

/**
 * Props passed to a tool's Display component in the Chain of Thought UI.
 */
export interface ToolDisplayProps {
  toolName: string;
  input: unknown;
  output: unknown;
  errorText?: string;
}

/**
 * Display-only definition of a main-process engine tool for the UI.
 */
export interface ToolDefinition {
  id: string;
  description: string;
  displayToolIds: string[];
  stepIcon?: LucideIcon;
  getStepLabel?: (input: unknown) => ReactNode;
  getConfirmationPreview?: (input: unknown) => ReactNode;
  Display: ComponentType<ToolDisplayProps>;
}
