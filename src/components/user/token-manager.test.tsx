import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TokenManager, type TokenManagerHandle } from "./token-manager";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/components/api-handle/token-handle", () => ({
  useTokenHandle: () => ({
    tokens: [],
    isLoading: false,
    currentTokenID: 0,
    handleListTokens: vi.fn(),
    handleRevokeToken: vi.fn(),
    handleCreateToken: vi.fn(),
    handleUpdateToken: vi.fn(),
    handleFetchTokenLogs: vi.fn(),
    handleRotateToken: vi.fn(),
    handleCleanExpiredTokens: vi.fn(),
  }),
}));
vi.mock("@/components/api-handle/vault-handle", () => ({
  useVaultHandle: () => ({ handleVaultList: vi.fn(async () => {}) }),
}));
vi.mock("@/components/common/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe("token dialog narrow-screen layout", () => {
  it("keeps actions outside the scrollable form and uses single-column fields below sm", async () => {
    const ref = createRef<TokenManagerHandle>();
    render(<TokenManager ref={ref} />);

    ref.current?.openCreate();
    const dialog = await screen.findByRole("dialog");
    const title = screen.getByRole("heading", { name: "ui.token.createTitle" });
    const header = title.parentElement as HTMLElement;
    const body = header.nextElementSibling as HTMLElement;
    const footer = body.nextElementSibling as HTMLElement;

    expect(dialog).toHaveClass("w-[calc(100vw-1.5rem)]", "max-h-[90vh]", "overflow-hidden");
    expect(header).toHaveClass("shrink-0");
    expect(body).toHaveClass("flex-1", "min-h-0", "overflow-y-auto");
    expect(footer).toHaveClass("shrink-0", "flex-row", "justify-end", "border-t");
    expect(screen.getByRole("button", { name: "ui.common.confirm" }).parentElement).toBe(footer);

    const form = body.firstElementChild as HTMLElement;
    expect(form).toHaveClass("grid-cols-1", "sm:grid-cols-2");
    const permissionSection = screen.getByText("ui.token.function").closest("div.sm\\:col-span-2");
    const permissionGrid = permissionSection?.querySelector("div.grid");
    expect(permissionGrid).toHaveClass("grid-cols-1", "sm:grid-cols-3");
    expect(permissionGrid?.querySelector(".sm\\:col-span-3")).not.toBeNull();
  });
});
