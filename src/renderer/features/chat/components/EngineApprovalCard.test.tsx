import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EngineApprovalCard } from "./EngineApprovalCard";

describe("EngineApprovalCard", () => {
  it("renders plain-English Risk Card and wires Allow once / Reject actions", () => {
    const onAllow = vi.fn();
    const onReject = vi.fn();

    render(
      <EngineApprovalCard
        approval={{
          approvalId: "apr-1",
          title: "Delete files or folders",
          reason: "This command permanently removes files inside your workspace.",
          commandPreview: "rm -rf ./dist",
          riskLevel: "high",
        }}
        onAllow={onAllow}
        onReject={onReject}
      />,
    );

    expect(screen.getByText("Delete files or folders")).toBeInTheDocument();
    expect(screen.getByText("rm -rf ./dist")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Allow once/i }));
    expect(onAllow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Reject/i }));
    expect(onReject).toHaveBeenCalledTimes(1);
  });
});
