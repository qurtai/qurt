import { ChainOfThoughtStep } from "@/components/ai-elements/chain-of-thought";
import { streamdownPlugins } from "@/components/ai-elements/message";
import { Streamdown } from "streamdown";
import { ToolOutput } from "@/components/ai-elements/tool";
import { getToolPartName, getToolStepStatus } from "../utils/messageParts";
import { ToolApprovalRequest } from "./ToolApprovalRequest";
import type { ToolDefinition, ToolDisplayProps } from "@/tools";
import type { UIMessage } from "ai";
import { BrainIcon } from "lucide-react";
import type { ComponentType } from "react";

type ToolStepItemProps = {
  part: UIMessage["parts"][number];
  messageId: string;
  partIndex: number;
  toolDef?: ToolDefinition | null;
  ToolDisplay?: ComponentType<ToolDisplayProps> | null;
};

export function ToolStepItem({
  part,
  toolDef,
  ToolDisplay: ToolDisplayComponent,
}: ToolStepItemProps) {
  if (part.type === "reasoning") {
    if (!part.text.trim()) {
      return null;
    }
    return (
      <ChainOfThoughtStep
        icon={BrainIcon}
        label="Reasoning"
        status={part.state === "streaming" ? "active" : "complete"}
        defaultOpen={false}
      >
        <Streamdown plugins={streamdownPlugins}>{part.text}</Streamdown>
      </ChainOfThoughtStep>
    );
  }

  if (!(part.type === "dynamic-tool" || part.type.startsWith("tool-"))) {
    return null;
  }

  const toolName = getToolPartName(part);
  if (!toolDef) {
    return null;
  }
  const input = "input" in part ? part.input : {};
  const output = "output" in part ? part.output : undefined;
  const errorText = "errorText" in part ? part.errorText : undefined;
  const needsApproval =
    "state" in part &&
    part.state === "approval-requested" &&
    part.approval;

  const showToolApproval = Boolean(needsApproval && part.approval);

  return (
    <ChainOfThoughtStep
      icon={toolDef.stepIcon}
      label={toolDef.getStepLabel?.(input) ?? toolName.replace(/_/g, " ")}
      status={getToolStepStatus(part)}
      defaultOpen={showToolApproval}
    >
      {showToolApproval && "approval" in part && part.approval ? (
        <ToolApprovalRequest
          approvalId={part.approval.id}
          toolName={toolName}
          input={input}
          preview={
            toolDef.getConfirmationPreview?.(input) ?? (
              <span className="text-sm">Allow this action?</span>
            )
          }
        />
      ) : output !== undefined || errorText ? (
        ToolDisplayComponent ? (
          <ToolDisplayComponent
            toolName={toolName}
            input={input}
            output={output}
            errorText={errorText}
          />
        ) : (
          <ToolOutput output={output} errorText={errorText} />
        )
      ) : (
        <div className="text-xs text-muted-foreground">
          {"state" in part && part.state === "approval-responded"
            ? "Approval recorded. Continuing..."
            : "Running..."}
        </div>
      )}
    </ChainOfThoughtStep>
  );
}
