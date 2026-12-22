import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileList } from "./file-list";
import type { File as FileDTO, FileListResponse } from "@/lib/types/file";
import type { Folder } from "@/lib/types/folder";

const mocks = vi.hoisted(() => ({
    handleFileList: vi.fn(),
    handleFolderFiles: vi.fn(),
    handleFolderList: vi.fn(),
    getRawFileUrl: vi.fn((vault: string, path: string) => `/api/file?vault=${vault}&path=${path}`),
}));

vi.mock("react-i18next", () => ({
    useTranslation: () => ({
        t: (key: string) => key,
    }),
}));

vi.mock("@/components/api-handle/file-handle", () => ({
    useFileHandle: () => ({
        handleFileList: mocks.handleFileList,
        handleDeleteFile: vi.fn(),
        handleRestoreFile: vi.fn(),
        getRawFileUrl: mocks.getRawFileUrl,
        handleFolderFiles: mocks.handleFolderFiles,
        handleFolderList: mocks.handleFolderList,
        handlePermanentDeleteFile: vi.fn(),
        handleClearFileRecycle: vi.fn(),
        handleRenameFile: vi.fn(),
    }),
}));

vi.mock("@/components/context/confirm-dialog-context", () => ({
    useConfirmDialog: () => ({
        openConfirmDialog: vi.fn(),
    }),
}));

vi.mock("@/components/ui/tooltip", () => ({
    Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/file/file-preview", () => ({
    FilePreview: ({ file, url }: { file: FileDTO; url: string }) => (
        <div data-testid="file-preview-url" data-path={file.path} data-url={url} data-size={String(file.size)} />
    ),
}));

const listResponse: FileListResponse = {
    list: [{ path: "img.png", pathHash: "h-img", contentHash: "c-img", size: 10, ctime: 1, mtime: 1, lastTime: 1 }],
    pager: { page: 1, pageSize: 10, totalRows: 1, totalPages: 1 },
};

const baseProps = {
    page: 1,
    setPage: vi.fn(),
    pageSize: 10,
    setPageSize: vi.fn(),
    searchKeyword: "",
    setSearchKeyword: vi.fn(),
    currentPath: "",
    setCurrentPath: vi.fn(),
    currentPathHash: "",
    setCurrentPathHash: vi.fn(),
    pathHashMap: {},
    setPathHashMap: vi.fn(),
};

describe("FileList vault switch", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        mocks.handleFolderList.mockImplementation((_v: string, _p: string, _ph: string, cb: (d: Folder[]) => void) => cb([]));
        mocks.handleFolderFiles.mockImplementation((_v: string, _p: string, _ph: string, _pg: number, _ps: number, _sb: string, _so: string, cb: (d: FileListResponse) => void) => cb(listResponse));
        mocks.handleFileList.mockImplementation((_v: string, _pg: number, _ps: number, _r: boolean, _kw: string, _sb: string, _so: string, cb: (d: FileListResponse) => void) => cb(listResponse));
    });

    it("clears open preview when switching vault", async () => {
        const { rerender } = render(<FileList vault="doge" {...baseProps} />);

        fireEvent.click(await screen.findByText("img.png"));
        expect(await screen.findByTestId("file-preview-url")).toBeInTheDocument();

        rerender(<FileList vault="other-vault" {...baseProps} />);
        await waitFor(() => {
            expect(screen.queryByTestId("file-preview-url")).not.toBeInTheDocument();
        });
    });
});
