import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { AlertTriangle, Download, LoaderCircle, Maximize2 } from "lucide-react";
import { useTheme } from "@/components/context/theme-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hydrateEmbeddedFiles, parseExcalidrawNote } from "./excalidraw-scene";
import "./excalidraw-assets";
import "@excalidraw/excalidraw/index.css";
import "./excalidraw.css";

export interface ExcalidrawViewerProps {
    /** Raw note content (or a plain .excalidraw JSON document). */
    content: string;
    /** Vault path, used for the title and download file name. */
    notePath?: string;
    /** Build an authorized URL for an attachment path. */
    resolveFileUrl: (path: string) => string | null;
    /** The share page has no fixed-height parent. */
    autoHeight?: boolean;
    /** Inline embeds and fenced blocks should not fill the whole viewport. */
    compact?: boolean;
}

function fileNameFromPath(path?: string): string {
    const name = (path ?? "drawing").split("/").pop() ?? "drawing";
    return name.replace(/\.md$/i, "").replace(/\.excalidraw$/i, "") || "drawing";
}

/**
 * Read-only Excalidraw canvas for `.excalidraw.md` notes. Rendered lazily by
 * MarkdownEditor so the editor bundle is only downloaded when a drawing is
 * actually opened.
 */
export default function ExcalidrawViewer({
    content,
    notePath,
    resolveFileUrl,
    autoHeight = false,
    compact = false,
}: ExcalidrawViewerProps) {
    const { resolvedTheme } = useTheme();
    const parsed = useMemo(() => parseExcalidrawNote(content), [content]);
    const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
    const [loadingImages, setLoadingImages] = useState(false);
    const [missingImages, setMissingImages] = useState(0);
    const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
    const fileName = fileNameFromPath(notePath);

    const fitToContent = useCallback((target?: ExcalidrawImperativeAPI | null) => {
        const current = target ?? apiRef.current;
        if (!current) return;
        requestAnimationFrame(() => {
            current.scrollToContent(undefined, { fitToContent: true, animate: false });
        });
    }, []);

    const handleApi = useCallback((next: ExcalidrawImperativeAPI) => {
        apiRef.current = next;
        setApi(next);
        fitToContent(next);
    }, [fitToContent]);

    const handleDownload = useCallback(() => {
        const current = apiRef.current;
        if (!current) return;

        const json = serializeAsJSON(
            current.getSceneElements(),
            current.getAppState(),
            current.getFiles(),
            "local",
        );
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${fileName}.excalidraw`;
        anchor.click();
        URL.revokeObjectURL(url);
    }, [fileName]);

    useEffect(() => {
        if (!api || !parsed) return;

        const pendingIds = Object.keys(parsed.embeddedFiles)
            .filter(id => !parsed.scene.files[id]?.dataURL);
        if (pendingIds.length === 0) return;

        const controller = new AbortController();
        let cancelled = false;
        setLoadingImages(true);
        setMissingImages(0);

        void hydrateEmbeddedFiles(parsed.scene, parsed.embeddedFiles, resolveFileUrl, {
            signal: controller.signal,
        }).then((files) => {
            if (cancelled) return;
            if (files.length > 0) {
                api.addFiles(files as Parameters<ExcalidrawImperativeAPI["addFiles"]>[0]);
                fitToContent(api);
            }
            setMissingImages(Math.max(0, pendingIds.length - files.length));
        }).finally(() => {
            if (!cancelled) setLoadingImages(false);
        });

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [api, parsed, resolveFileUrl, fitToContent]);

    if (!parsed) {
        return (
            <div className="fns-excalidraw fns-excalidraw--auto">
                <div className="fns-excalidraw__error">
                    <AlertTriangle className="size-8 text-amber-500" />
                    <p className="text-sm font-medium text-foreground">无法解析 Excalidraw 绘图</p>
                    <p className="max-w-md break-all text-xs">
                        {notePath || "该文件不包含可识别的 Excalidraw 场景。"}
                    </p>
                    <details className="mt-2 w-full max-w-2xl text-left">
                        <summary className="cursor-pointer select-none text-xs text-muted-foreground hover:text-foreground">
                            查看原始内容片段
                        </summary>
                        <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted p-3 text-left font-mono text-[11px] whitespace-pre-wrap">
                            {content.slice(0, 4000)}
                        </pre>
                    </details>
                </div>
            </div>
        );
    }

    return (
        <div className={cn("fns-excalidraw", autoHeight && "fns-excalidraw--auto", compact && "fns-excalidraw--inline")}>
            <div className="fns-excalidraw__bar">
                <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded-md bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                        Excalidraw
                    </span>
                    <span className="truncate text-xs text-muted-foreground" title={notePath}>
                        {fileName}
                    </span>
                    {loadingImages && (
                        <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                            <LoaderCircle className="size-3 animate-spin" />
                            图片加载中…
                        </span>
                    )}
                    {!loadingImages && missingImages > 0 && (
                        <span className="shrink-0 text-[11px] text-amber-600 dark:text-amber-400">
                            {missingImages} 张图片未加载
                        </span>
                    )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => fitToContent()}
                        disabled={!api}
                    >
                        <Maximize2 className="size-4" />
                        <span className="hidden sm:inline">适应画布</span>
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleDownload}
                        disabled={!api}
                    >
                        <Download className="size-4" />
                        <span className="hidden sm:inline">下载</span>
                    </Button>
                </div>
            </div>
            <div className="fns-excalidraw__canvas">
                <Excalidraw
                    excalidrawAPI={handleApi}
                    initialData={parsed.scene as unknown as ExcalidrawInitialDataState}
                    theme={resolvedTheme}
                    viewModeEnabled
                    autoFocus={false}
                    handleKeyboardGlobally={false}
                    validateEmbeddable={false}
                    UIOptions={{
                        canvasActions: {
                            changeViewBackgroundColor: false,
                            clearCanvas: false,
                            export: false,
                            loadScene: false,
                            saveToActiveFile: false,
                            saveAsImage: false,
                            toggleTheme: false,
                        },
                    }}
                    onLinkOpen={(element, event) => {
                        if (!element.link) return;
                        event.preventDefault();
                        window.open(element.link, "_blank", "noopener,noreferrer");
                    }}
                />
            </div>
        </div>
    );
}
