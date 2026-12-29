import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FilePreview } from "./file-preview";
import type { File as FileDTO } from "@/lib/types/file";
import { MAX_TEXT_PREVIEW_BYTES } from "@/lib/utils/file-preview";

vi.mock("react-i18next", () => ({
    initReactI18next: {
        type: "3rdParty",
        init: vi.fn(),
    },
    useTranslation: () => ({
        t: (key: string) => key,
    }),
}));

function makeFile(path: string, size = 10): FileDTO {
    return {
        path,
        pathHash: "path-hash",
        contentHash: "content-hash",
        size,
        mtime: 0,
        ctime: 0,
        lastTime: 0,
    };
}

function textResponse(text: string, headers: Record<string, string> = {}) {
    const bytes = new TextEncoder().encode(text);
    return {
        ok: true,
        headers: new Headers(headers),
        body: new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(bytes);
                controller.close();
            },
        }),
        arrayBuffer: async () => bytes.buffer,
    };
}

describe("FilePreview", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("renders an HTML attachment in a sandboxed iframe", () => {
        const { container } = render(
            <FilePreview
                file={makeFile("reports/large-report.html")}
                url="/api/file/raw"
                onClose={vi.fn()}
            />
        );

        const preview = container.querySelector("iframe")!;
        expect(preview).toHaveAttribute("sandbox", "");
        expect(preview).toHaveAttribute("referrerpolicy", "no-referrer");
    });

    it("renders a PDF attachment in an iframe", () => {
        const { container } = render(
            <FilePreview
                file={makeFile("reports/monthly-report.pdf")}
                url="/api/file/raw"
                onClose={vi.fn()}
            />
        );

        expect(container.querySelector("iframe")).toHaveAttribute("src", "/api/file/raw");
    });

    it("loads text attachments through the raw file API", async () => {
        const fetchMock = vi.fn().mockResolvedValue(textResponse('{"ready": true}'));
        vi.stubGlobal("fetch", fetchMock);

        render(
            <FilePreview
                file={makeFile("reports/data.json")}
                url="/api/file/raw"
                onClose={vi.fn()}
            />
        );

        expect(await screen.findByText('{"ready": true}')).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledWith("/api/file/raw", expect.objectContaining({ cache: "no-store" }));
    });

    it("renders as an embedded panel when requested", () => {
        const { container } = render(
            <FilePreview
                file={makeFile("reports/large-report.html")}
                url="/api/file/raw"
                variant="panel"
                onClose={vi.fn()}
            />
        );

        expect(container.querySelector(".fixed")).not.toBeInTheDocument();
        expect(container.querySelector(".h-full")).toBeInTheDocument();
    });

    it("文件大小超过 2 MiB 时不请求内容并提示过大，保留下载入口", async () => {
        const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        render(
            <FilePreview
                file={makeFile("logs/huge.log", MAX_TEXT_PREVIEW_BYTES + 1)}
                url="/api/file/raw-huge"
                onClose={vi.fn()}
            />
        );

        expect(await screen.findByText("ui.file.textTooLarge")).toBeInTheDocument();
        expect(fetchMock).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("ui.file.browserDownload"));
        expect(openSpy).toHaveBeenCalledWith("/api/file/raw-huge", "_blank");
    });

    it("文件大小未超限时响应头 Content-Length 超限则取消响应体且不读取正文", async () => {
        const cancel = vi.fn().mockResolvedValue(undefined);
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            headers: new Headers({ "content-length": String(MAX_TEXT_PREVIEW_BYTES + 100) }),
            body: { cancel },
            arrayBuffer: vi.fn(),
        });
        vi.stubGlobal("fetch", fetchMock);

        render(
            <FilePreview
                file={makeFile("logs/stream.log", 128)}
                url="/api/file/raw"
                onClose={vi.fn()}
            />
        );

        expect(await screen.findByText("ui.file.textTooLarge")).toBeInTheDocument();
        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it("无 Content-Length 时流式计数超限及时 cancel 并停止继续读取", async () => {
        const chunk = new Uint8Array(1024 * 1024).fill(0x61);
        const cancelMock = vi.fn().mockResolvedValue(undefined);
        const releaseLockMock = vi.fn();
        const readMock = vi.fn()
            .mockResolvedValueOnce({ done: false, value: chunk })
            .mockResolvedValueOnce({ done: false, value: chunk })
            .mockResolvedValueOnce({ done: false, value: chunk })
            .mockResolvedValue({ done: true, value: undefined });

        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
            ok: true,
            headers: new Headers(),
            body: {
                getReader: () => ({
                    read: readMock,
                    cancel: cancelMock,
                    releaseLock: releaseLockMock,
                }),
            },
        }));

        render(
            <FilePreview
                file={makeFile("logs/chunked.log", 128)}
                url="/api/file/raw"
                onClose={vi.fn()}
            />
        );

        expect(await screen.findByText("ui.file.textTooLarge")).toBeInTheDocument();
        expect(readMock).toHaveBeenCalledTimes(3);
        expect(cancelMock).toHaveBeenCalledTimes(1);
        expect(releaseLockMock).toHaveBeenCalledTimes(1);
        expect(screen.getByText("ui.file.browserDownload")).toBeInTheDocument();
    });

    it("旧端无流且无 Content-Length 时不做无界 arrayBuffer 读取，超限也拒绝内联", async () => {
        const arrayBufferMock = vi.fn().mockResolvedValue(new ArrayBuffer(MAX_TEXT_PREVIEW_BYTES + 1));
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
            ok: true,
            headers: new Headers(),
            body: null,
            arrayBuffer: arrayBufferMock,
        }));

        const { unmount } = render(
            <FilePreview
                file={makeFile("logs/nolen.log", 128)}
                url="/api/file/raw"
                onClose={vi.fn()}
            />
        );

        expect(await screen.findByText("ui.file.previewLoadError")).toBeInTheDocument();
        expect(arrayBufferMock).not.toHaveBeenCalled();
        unmount();

        // 有明确且不超限的 Content-Length 时才允许无流兜底读取，并复核实际字节数
        const fallbackBuffer = vi.fn().mockResolvedValue(new TextEncoder().encode("small ok").buffer);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
            ok: true,
            headers: new Headers({ "content-length": "8" }),
            body: null,
            arrayBuffer: fallbackBuffer,
        }));

        render(
            <FilePreview
                file={makeFile("logs/nostream.log", 8)}
                url="/api/file/raw2"
                onClose={vi.fn()}
            />
        );
        expect(await screen.findByText("small ok")).toBeInTheDocument();
        expect(fallbackBuffer).toHaveBeenCalledTimes(1);
    });

    it("文本后缀但内容为二进制时退回下载提示而非乱码", async () => {
        const binary = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
            ok: true,
            headers: new Headers({ "content-length": String(binary.byteLength) }),
            arrayBuffer: async () => binary.buffer,
            body: null,
        }));

        const { container } = render(
            <FilePreview
                file={makeFile("data/fake.txt", binary.byteLength)}
                url="/api/file/raw"
                onClose={vi.fn()}
            />
        );

        expect(await screen.findByText("ui.file.binaryPreviewFallback")).toBeInTheDocument();
        expect(container.querySelector("pre")).not.toBeInTheDocument();
        expect(screen.getByText("ui.file.browserDownload")).toBeInTheDocument();
    });

    it("合法 JSON（含 status:false/code 字段）或 text/plain 下 JSON 不误判为业务错误", async () => {
        const jsonText = '{"status": false, "code": 404, "message": "fixture"}';
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
            textResponse(jsonText, { "content-type": "application/json" })
        ));

        const { unmount } = render(
            <FilePreview
                file={makeFile("config/data.json")}
                url="/api/file/json"
                onClose={vi.fn()}
            />
        );
        expect(await screen.findByText(jsonText)).toBeInTheDocument();
        unmount();

        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
            textResponse('{"status": false, "code": 1}', { "content-type": "application/json" })
        ));
        render(
            <FilePreview
                file={makeFile("notes/log.txt")}
                url="/api/file/txt"
                onClose={vi.fn()}
            />
        );
        expect(await screen.findByText('{"status": false, "code": 1}')).toBeInTheDocument();
    });

    it("切换文件或卸载时中止进行中的请求且忽略迟到结果", async () => {
        const signals: AbortSignal[] = [];
        let resolveFirst: ((value: unknown) => void) | undefined;
        const fetchMock = vi.fn()
            .mockImplementationOnce((_url, init: RequestInit) => {
                if (init.signal) signals.push(init.signal);
                return new Promise(resolve => { resolveFirst = resolve; });
            })
            .mockImplementationOnce((_url, init: RequestInit) => {
                if (init.signal) signals.push(init.signal);
                return Promise.resolve(textResponse("second file"));
            });
        vi.stubGlobal("fetch", fetchMock);

        const { rerender, unmount } = render(
            <FilePreview file={makeFile("a.txt")} url="/api/file/a" onClose={vi.fn()} />
        );
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

        rerender(<FilePreview file={makeFile("b.txt")} url="/api/file/b" onClose={vi.fn()} />);
        await waitFor(() => expect(signals[0].aborted).toBe(true));
        expect(await screen.findByText("second file")).toBeInTheDocument();

        // 第一个请求即使迟到完成也不覆盖当前内容
        resolveFirst?.(textResponse("stale first"));
        await Promise.resolve();
        expect(screen.queryByText("stale first")).not.toBeInTheDocument();

        unmount();
        expect(signals[1].aborted).toBe(true);
    });

    it("网络加载失败时显示加载失败提示并保留下载入口", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));

        render(
            <FilePreview file={makeFile("a.txt")} url="/api/file/a" onClose={vi.fn()} />
        );

        expect(await screen.findByText("ui.file.previewLoadError")).toBeInTheDocument();
        expect(screen.getByText("ui.file.browserDownload")).toBeInTheDocument();
    });
});
