import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VersionOverview } from "./version-overview";

const mocks = vi.hoisted(() => ({
  versionInfo: {
    version: "3.8.0",
    gitTag: "2000.01.01.release",
    buildTime: "2000-01-01T00:00:00+0800",
    versionIsNew: true,
    versionNewName: "3.9.0",
    versionNewLink: "https://github.com/haierkeys/fast-note-sync-service/releases/tag/3.9.0",
    versionNewChangelog: "",
    versionNewChangelogContent: "",
    versionHistory: null,
  },
}));

vi.mock("@/components/note/markdown-editor", () => ({ transformObsidianSyntax: vi.fn() }));

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
    }),
  };
});

vi.mock("@/components/api-handle/use-version", () => ({
  useVersion: () => ({
    versionInfo: mocks.versionInfo,
    isLoading: false,
  }),
}));

vi.mock("@/components/api-handle/use-update-check", () => ({
  useUpdateCheck: () => ({
    checkUpdate: vi.fn(),
    isChecking: false,
    updateResult: null,
  }),
}));

vi.mock("@/components/context/theme-context", () => ({
  useTheme: () => ({
    resolvedTheme: "light",
  }),
}));

vi.mock("@/components/context/confirm-dialog-context", () => ({
  useConfirmDialog: () => ({
    openConfirmDialog: vi.fn(),
  }),
}));

describe("VersionOverview version links", () => {
  it.each([
    "https://github.com/haierkeys/fast-note-sync-service/releases/tag/",
    "https://cnb.cool/haierkeys/fast-note-sync-service/-/releases/tag/",
  ])("keeps current and latest release links distinct on %s", (base) => {
    mocks.versionInfo.version = "3.8.0";
    mocks.versionInfo.versionNewLink = base + "3.9.0";
    render(<VersionOverview showUpgrade={false} />);
    expect(screen.getByRole("link", { name: "3.8.0" })).toHaveAttribute("href", base + "3.8.0");
    expect(screen.getByRole("link", { name: /ui\.system\.viewRelease/ })).toHaveAttribute("href", base + "3.9.0");
  });

  it.each([
    ["dev", "https://github.com/haierkeys/fast-note-sync-service/releases/tag/3.9.0"],
    ["3.8.0", ""],
  ])("renders plain text when no release can be inferred for %s", (version, link) => {
    mocks.versionInfo.version = version;
    mocks.versionInfo.versionNewLink = link;
    render(<VersionOverview showUpgrade={false} />);
    expect(screen.getByText(version).closest("a")).toBeNull();
  });
});
