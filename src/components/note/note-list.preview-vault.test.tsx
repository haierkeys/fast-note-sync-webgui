import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NoteList, type ShareFilterType, type ViewModeType } from "./note-list";
import type { File as FileDTO, FileListResponse } from "@/lib/types/file";
import type { NoteListResponse } from "@/lib/types/note";

const mocks = vi.hoisted(() => ({
    handleNoteList: vi.fn(),
    handleFolderList: vi.fn(),
    handleFolderNotes: vi.fn(),
    handleFolderFiles: vi.fn(),
    handleFileList: vi.fn(),
    handleGetNoteSharePaths: vi.fn(),
    handleNoteListByPaths: vi.fn(),
    getRawFileUrl: vi.fn((vault: string, path: string) => `/api/file?vault=${vault}&path=${path}`),
}));

vi.mock("react-i18next", () => ({
    useTranslation: () => ({
        t: (key: string) => key,
    }),
}));

vi.mock("@/components/api-handle/note-handle", () => ({
    useNoteHandle: () => ({
        handleNoteList: mocks.handleNoteList,
        handleDeleteNote: vi.fn(),
        handleRestoreNote: vi.fn(),
        handleFolderList: mocks.handleFolderList,
        handleFolderNotes: mocks.handleFolderNotes,
        handlePermanentDeleteNote: vi.fn(),
        handleClearNoteRecycle: vi.fn(),
        handleRenameNote: vi.fn(),
        handleNoteListByPaths: mocks.handleNoteListByPaths,
        handleDeleteFolder: vi.fn(),
        handleCreateFolder: vi.fn(),
    }),
}));

vi.mock("@/components/api-handle/file-handle", () => ({
    useFileHandle: () => ({
        handleFileList: mocks.handleFileList,
        handleDeleteFile: vi.fn(),
        getRawFileUrl: mocks.getRawFileUrl,
        handleFolderFiles: mocks.handleFolderFiles,
        handleRenameFile: vi.fn(),
        handleFileUpload: vi.fn(),
    }),
}));

vi.mock("@/components/api-handle/share-handle", () => ({
    useShareHandle: () => ({
        handleGetNoteSharePaths: mocks.handleGetNoteSharePaths,
    }),
}));

vi.mock("@/components/context/confirm-dialog-context", () => ({
    useConfirmDialog: () => ({
        openConfirmDialog: vi.fn(),
    }),
}));

vi.mock("@/hooks/use-mobile", () => ({
    useMobile: () => false,
}));

vi.mock("@/components/share/share-modal", () => ({
    ShareModal: () => null,
}));

vi.mock("@/components/file/file-preview", () => ({
    FilePreview: ({ file, url }: { file: FileDTO; url: string }) => (
        <div data-testid="file-preview-url" data-path={file.path} data-url={url} data-size={String(file.size)} />
    ),
}));

vi.mock("@/components/ui/tooltip", () => ({
    Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
    DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DropdownMenuItem: ({ children }: { children: React.ReactNode }) => <button type="button">{children}</button>,
}));

function Harness({ vault = "doge" }: { vault?: string }) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [searchKeyword, setSearchKeyword] = useState("");
    const [currentPath, setCurrentPath] = useState("");
    const [currentPathHash, setCurrentPathHash] = useState("");
    const [pathHashMap, setPathHashMap] = useState<Record<string, string>>({});
    const [shareFilter, setShareFilter] = useState<ShareFilterType>(null);
    const [viewMode, setViewMode] = useState<ViewModeType>("flat-file");

    return (
        <NoteList
            vault={vault}
            onSelectNote={vi.fn()}
            onCreateNote={vi.fn()}
            page={page}
            setPage={setPage}
            pageSize={pageSize}
            setPageSize={setPageSize}
            onViewHistory={vi.fn()}
            isRecycle={false}
            searchKeyword={searchKeyword}
            setSearchKeyword={setSearchKeyword}
            currentPath={currentPath}
            setCurrentPath={setCurrentPath}
            currentPathHash={currentPathHash}
            setCurrentPathHash={setCurrentPathHash}
            pathHashMap={pathHashMap}
            setPathHashMap={setPathHashMap}
            shareFilter={shareFilter}
            setShareFilter={setShareFilter}
            viewMode={viewMode}
            setViewMode={setViewMode}
        />
    );
}

describe("NoteList vault switch", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.handleGetNoteSharePaths.mockImplementation((_v: string, cb: (p: string[]) => void) => cb([]));
        mocks.handleFolderList.mockImplementation((_v: string, _p: string, _ph: string, cb: (d: unknown[]) => void) => cb([]));
        mocks.handleFolderNotes.mockImplementation((_v: string, _p: string, _ph: string, _pg: number, _ps: number, _sb: string, _so: string, cb: (d: NoteListResponse) => void) =>
            cb({ list: [], pager: { page: 1, pageSize: 10, totalRows: 0 } })
        );
        mocks.handleFolderFiles.mockImplementation((_v: string, _p: string, _ph: string, _pg: number, _ps: number, _sb: string, _so: string, cb: (d: FileListResponse) => void) =>
            cb({ list: [], pager: { page: 1, pageSize: 10, totalRows: 0, totalPages: 0 } })
        );
        mocks.handleNoteList.mockImplementation((_v: string, _pg: number, _ps: number, _kw: string, _r: boolean, _sm: string, _sc: boolean, _sb: string, _so: string, cb: (d: NoteListResponse) => void) =>
            cb({ list: [], pager: { page: 1, pageSize: 10, totalRows: 0 } })
        );
        mocks.handleFileList.mockImplementation((_v: string, _pg: number, _ps: number, _r: boolean, _kw: string, _sb: string, _so: string, cb: (d: FileListResponse) => void) =>
            cb({
                list: [{ path: "a.png", pathHash: "h-a", contentHash: "c-a", size: 1, ctime: 1, mtime: 1, lastTime: 1 }],
                pager: { page: 1, pageSize: 10, totalRows: 1, totalPages: 1 },
            })
        );
    });

    it("clears open preview when switching vault", async () => {
        const { rerender } = render(<Harness vault="doge" />);

        fireEvent.click(await screen.findByText("a.png"));
        expect(await screen.findByTestId("file-preview-url")).toBeInTheDocument();

        rerender(<Harness vault="other-vault" />);
        await waitFor(() => {
            expect(screen.queryByTestId("file-preview-url")).not.toBeInTheDocument();
        });
    });
});
