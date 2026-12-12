import { useEffect, useState } from "react";
import ExcalidrawViewer from "./excalidraw-viewer";
import { MAX_EXCALIDRAW_NOTE_CHARS } from "./excalidraw-url";

interface ExcalidrawEmbedProps {
    /** The wiki-link target, e.g. "Drawing.excalidraw" or "folder/Drawing". */
    target: string;
    /** Load a drawing note's raw markdown content (null when not found). */
    loadContent: (target: string) => Promise<string | null>;
    resolveFileUrl: (path: string) => string | null;
}

/**
 * Obsidian wiki embeds usually omit the real file extension:
 * `![[Drawing.excalidraw]]` points at `Drawing.excalidraw.md`. Try the common
 * candidates in order and render the first one that exists.
 */
function buildCandidates(target: string): string[] {
    const clean = target.replace(/^\/+/, "").trim();
    if (!clean) return [];

    const candidates = [clean];
    if (/\.excalidraw$/i.test(clean)) {
        candidates.push(`${clean}.md`);
    } else if (!/\.excalidraw\.md$/i.test(clean)) {
        candidates.push(`${clean}.excalidraw.md`, `${clean}.excalidraw`);
        if (!/\.md$/i.test(clean)) candidates.push(`${clean}.md`);
    }

    return [...new Set(candidates)];
}

export default function ExcalidrawEmbed({ target, loadContent, resolveFileUrl }: ExcalidrawEmbedProps) {
    const [content, setContent] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        setContent(null);
        setFailed(false);

        void (async () => {
            // 1. Obsidian drawings are notes (*.excalidraw.md). Use the note
            //    search API so ![[Drawing.excalidraw]] also works when the file
            //    lives in a subfolder.
            const noteContent = await loadContent(target);
            if (cancelled) return;
            if (noteContent !== null) {
                setContent(noteContent);
                return;
            }

            // 2. Fall back to a plain *.excalidraw attachment (raw JSON file).
            for (const candidate of buildCandidates(target)) {
                if (!/\.excalidraw$/i.test(candidate)) continue;
                const url = resolveFileUrl(candidate);
                if (!url) continue;
                try {
                    const response = await fetch(url, { cache: "no-store" });
                    if (!response.ok) continue;
                    const contentLength = response.headers.get("content-length");
                    if (contentLength) {
                        const length = Number(contentLength);
                        if (Number.isFinite(length) && length > MAX_EXCALIDRAW_NOTE_CHARS) continue;
                    }
                    const text = await response.text();
                    if (text.length > MAX_EXCALIDRAW_NOTE_CHARS) continue;
                    if (!cancelled) setContent(text);
                    return;
                } catch {
                    // Try the next candidate.
                }
            }
            if (!cancelled) setFailed(true);
        })();

        return () => {
            cancelled = true;
        };
    }, [target, loadContent, resolveFileUrl]);

    if (failed) {
        return (
            <div className="my-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-700 dark:border-amber-900/30 dark:bg-amber-950/20 dark:text-amber-300">
                无法加载 Excalidraw 绘图：{target}
            </div>
        );
    }

    if (content === null) {
        return (
            <div className="my-4 flex min-h-[200px] items-center justify-center rounded-lg border border-border/60 bg-muted/20 text-xs text-muted-foreground">
                正在加载绘图…
            </div>
        );
    }

    return (
        <ExcalidrawViewer
            content={content}
            notePath={target}
            resolveFileUrl={resolveFileUrl}
            autoHeight
            compact
        />
    );
}
