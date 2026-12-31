import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tooltip } from "./tooltip";

describe("Tooltip", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    ["start", 2, 12],
    ["center", 220, 180],
    ["end", 220, 140],
    ["center", window.innerWidth - 22, window.innerWidth - 112],
  ] as const)("keeps %s aligned text inside the viewport at x=%i", (align, x, expected) => {
    render(<Tooltip content="说明" align={align} side="bottom">操作</Tooltip>);
    const trigger = screen.getByRole("button");
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(new DOMRect(x, 100, 20, 20));
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    fireEvent.mouseEnter(trigger);
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.getByRole("tooltip").style.left).toBe(`${expected}px`);
  });

  it("discards a pending timer when disabled", () => {
    const { rerender } = render(<Tooltip content="说明">操作</Tooltip>);
    fireEvent.mouseEnter(screen.getByRole("button"));
    rerender(<Tooltip content="说明" disabled>操作</Tooltip>);
    act(() => { vi.advanceTimersByTime(300); });
    rerender(<Tooltip content="说明">操作</Tooltip>);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows the description on focus and closes on blur or Escape", () => {
    render(<Tooltip content="说明">操作</Tooltip>);
    const trigger = screen.getByRole("button");
    fireEvent.focus(trigger);
    act(() => { vi.advanceTimersByTime(300); });
    expect(trigger).toHaveAttribute("aria-describedby", screen.getByRole("tooltip").id);
    fireEvent.blur(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.mouseEnter(trigger);
    fireEvent.focus(trigger);
    fireEvent.keyDown(trigger, { key: "Escape" });
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
