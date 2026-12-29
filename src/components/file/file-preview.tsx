import { X, ExternalLink, Download, FileText, FileCode, Paperclip, Loader2 } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useRef, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { File } from "@/lib/types/file";
import { buildApiHeaders } from "@/lib/utils/api-headers";
import { decodeTextPreviewBuffer, MAX_TEXT_PREVIEW_BYTES } from "@/lib/utils/file-preview";


interface FilePreviewProps {
    file: File;
    url: string;
    onClose: () => void;
    variant?: "floating" | "panel";
}

interface PreviewSize {
    width: number;
    height: number;
}

const HTML_EXTENSIONS = ["htm", "html"];
const TEXT_EXTENSIONS = ["txt", "md", "csv", "log", "xml", "yaml", "yml", "ini", "js", "ts", "jsx", "tsx", "py", "sh", "bat", "go", "css", "json", "c", "cpp", "rs", "php"];

type TextPreviewError = "too_large" | "binary" | "error";

async function readResponseUpTo(
    response: Response,
    maxBytes: number,
    contentLength: number | null,
    signal: AbortSignal
): Promise<ArrayBuffer | null> {
    if (response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;

        try {
            while (!signal.aborted) {
                const { done, value } = await reader.read();
                if (done || signal.aborted) break;
                if (!value) continue;

                totalBytes += value.byteLength;
                if (totalBytes > maxBytes) {
                    await reader.cancel().catch(() => undefined);
                    return null;
                }
                chunks.push(value);
            }
        } finally {
            reader.releaseLock?.();
        }

        if (signal.aborted) return null;
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
        }
        return merged.buffer;
    }

    // 无流可逐段中止时，只在响应头明确给出且不超限的长度下读取，避免无界整包读入内存
    if (contentLength === null) {
        if (response.body && typeof response.body.cancel === "function") {
            await response.body.cancel().catch(() => undefined);
        }
        throw new Error("Cannot bound text preview without a stream or content length");
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
        return null;
    }
    return buffer;
}

export function FilePreview({ file, url, onClose, variant = "floating" }: FilePreviewProps) {
    const { t } = useTranslation();
    const ext = file.path.split('.').pop()?.toLowerCase() || '';
    const isImage = ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'bmp'].includes(ext);
    const isAudio = ['mp3', 'wav', 'flac', 'ogg', 'm4a'].includes(ext);
    const isVideo = ['mp4', 'webm', 'mkv', 'avi', 'mov'].includes(ext);
    const isPdf = ext === 'pdf';
    const isHtml = HTML_EXTENSIONS.includes(ext);
    const isText = TEXT_EXTENSIONS.includes(ext);
    const isCode = isHtml || isText;
    const hasLoadablePreview = isImage || isAudio || isVideo || isPdf || isHtml || isText;
    const isFloating = variant === "floating";

    const fileName = file.path.split('/').pop() || file.path;
    const mediaRef = useRef<HTMLMediaElement>(null);
    const previewRef = useRef<HTMLDivElement>(null);
    const resizeStartRef = useRef<{ x: number; y: number; size: PreviewSize } | null>(null);
    const [isLoading, setIsLoading] = useState(hasLoadablePreview);
    const [previewSize, setPreviewSize] = useState<PreviewSize | null>(null);
    const [textContent, setTextContent] = useState("");
    const [textError, setTextError] = useState<TextPreviewError | null>(null);

    // 只有实际嵌入的媒体会触发加载事件，其他类型直接显示文件操作。
    useEffect(() => {
        setIsLoading(hasLoadablePreview);
    }, [url, hasLoadablePreview]);

    useEffect(() => {
        if (!isText) {
            setTextContent("");
            setTextError(null);
            return;
        }

        if (file.size > MAX_TEXT_PREVIEW_BYTES) {
            setTextContent("");
            setTextError("too_large");
            setIsLoading(false);
            return;
        }

        const controller = new AbortController();
        setTextContent("");
        setTextError(null);
        setIsLoading(true);

        const loadText = async () => {
            try {
                const response = await fetch(url, {
                    cache: "no-store",
                    signal: controller.signal,
                    headers: buildApiHeaders({
                        token: localStorage.getItem("token"),
                        includeContentType: false,
                        includeDomain: false,
                        includeLang: false,
                    }),
                });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);

                const contentLengthHeader = response.headers?.get?.("content-length");
                const parsedLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
                const contentLength = Number.isFinite(parsedLength) && parsedLength >= 0 ? parsedLength : null;

                if (contentLength !== null && contentLength > MAX_TEXT_PREVIEW_BYTES) {
                    if (response.body && typeof response.body.cancel === "function") {
                        await response.body.cancel().catch(() => undefined);
                    }
                    if (!controller.signal.aborted) setTextError("too_large");
                    return;
                }

                const buffer = await readResponseUpTo(response, MAX_TEXT_PREVIEW_BYTES, contentLength, controller.signal);
                if (controller.signal.aborted) return;

                if (buffer === null) {
                    setTextError("too_large");
                    return;
                }

                const decoded = decodeTextPreviewBuffer(buffer, MAX_TEXT_PREVIEW_BYTES);
                if (decoded.ok) {
                    setTextContent(decoded.text);
                    setTextError(null);
                } else {
                    setTextError(decoded.reason);
                }
            } catch (error) {
                if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
                    return;
                }
                setTextError("error");
            } finally {
                if (!controller.signal.aborted) {
                    setIsLoading(false);
                }
            }
        };

        void loadText();

        return () => controller.abort();
    }, [isText, url, file.size]);

    // 加载记忆的音量
    useEffect(() => {
        const savedVolume = localStorage.getItem('preview-volume');
        if (savedVolume && mediaRef.current) {
            mediaRef.current.volume = parseFloat(savedVolume);
        }
    }, [url]);

    // 处理音量变化并保存
    const handleVolumeChange = (e: React.SyntheticEvent<HTMLMediaElement>) => {
        localStorage.setItem('preview-volume', e.currentTarget.volume.toString());
    };

    const handleLoaded = () => {
        setIsLoading(false);
    };

    const textErrorMessage = textError === "too_large"
        ? t("ui.file.textTooLarge")
        : textError === "binary"
            ? t("ui.file.binaryPreviewFallback")
            : textError === "error"
                ? t("ui.file.previewLoadError")
                : t("ui.file.unsupportedPreview");

    const handleResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.pointerType !== "mouse" || !previewRef.current) return;

        event.preventDefault();
        const { width, height } = previewRef.current.getBoundingClientRect();
        resizeStartRef.current = { x: event.clientX, y: event.clientY, size: { width, height } };
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const handleResizeMove = (event: React.PointerEvent<HTMLDivElement>) => {
        const resizeStart = resizeStartRef.current;
        if (!resizeStart) return;

        const maxWidth = Math.max(320, window.innerWidth - 48);
        const maxHeight = Math.max(200, window.innerHeight * 0.8);
        setPreviewSize({
            width: Math.min(maxWidth, Math.max(320, resizeStart.size.width - (event.clientX - resizeStart.x))),
            height: Math.min(maxHeight, Math.max(200, resizeStart.size.height - (event.clientY - resizeStart.y))),
        });
    };

    const handleResizeEnd = (event: React.PointerEvent<HTMLDivElement>) => {
        resizeStartRef.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
    };

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0, y: 50, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 50, scale: 0.9 }}
                className={`bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col ${isFloating
                    ? "fixed bottom-6 right-6 z-100 w-[320px] sm:w-100 max-h-[80vh]"
                    : "h-full min-h-[420px] w-full"
                }`}
                ref={previewRef}
                style={isFloating ? previewSize ?? undefined : undefined}
            >
                {isFloating && (
                    <div
                        aria-hidden="true"
                        className="absolute -left-1 -top-1 z-20 h-5 w-5 cursor-nwse-resize touch-none"
                        onPointerDown={handleResizeStart}
                        onPointerMove={handleResizeMove}
                        onPointerUp={handleResizeEnd}
                        onPointerCancel={handleResizeEnd}
                    />
                )}
                {/* 头部 */}
                <div className="flex items-center justify-between p-3 border-b border-border bg-muted/50">
                    <div className="flex flex-col min-w-0">
                        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                            {isImage ? t("ui.file.imagePreview") : isAudio ? t("ui.file.audioPreview") : isVideo ? t("ui.file.videoPreview") : isPdf ? t("ui.file.pdfPreview") : isCode ? t("ui.file.codePreview") : t("ui.file.detail")}
                        </span>
                        <h3 className="text-sm font-semibold truncate pr-2" title={fileName}>
                            {fileName}
                        </h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-xl"
                            aria-label={t("ui.file.openInNewWindow")}
                            onClick={() => window.open(url, '_blank')}
                        >
                            <ExternalLink className="h-4 w-4" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-xl hover:bg-destructive/10 hover:text-destructive"
                            aria-label={t("ui.common.close")}
                            onClick={onClose}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                </div>

                {/* 内容区域 */}
                <div className="relative p-4 flex items-center justify-center bg-black/5 min-h-50 overflow-hidden text-center">
                    {/* 加载动画过度层 */}
                    <AnimatePresence>
                        {isLoading && (
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-card/80 backdrop-blur-sm pointer-events-none"
                            >
                                <Loader2 className="h-8 w-8 animate-spin text-primary mb-2" />
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {isImage && (
                        <img
                            key={url}
                            src={url}
                            alt={fileName}
                            className={`max-w-full max-h-[70vh] object-contain rounded-lg shadow-sm transition-opacity duration-300 ${isLoading ? 'opacity-0' : 'opacity-100'}`}
                            onLoad={handleLoaded}
                            onError={handleLoaded}
                        />
                    )}
                    {isAudio && (
                        <div key={url} className="w-full py-8">
                            <div className="mb-4 flex justify-center">
                                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary animate-pulse">
                                    <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
                                        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                                    </svg>
                                </div>
                            </div>
                            <audio
                                ref={mediaRef as React.RefObject<HTMLAudioElement>}
                                src={url}
                                controls
                                autoPlay
                                className="w-full"
                                onVolumeChange={handleVolumeChange}
                                onLoadedMetadata={handleLoaded}
                                onCanPlay={handleLoaded}
                                onError={handleLoaded}
                            />
                        </div>
                    )}
                    {isVideo && (
                        <video
                            key={url}
                            ref={mediaRef as React.RefObject<HTMLVideoElement>}
                            src={url}
                            controls
                            autoPlay
                            className={`max-w-full max-h-[70vh] object-contain rounded-lg shadow-sm transition-opacity duration-300 ${isLoading ? 'opacity-0' : 'opacity-100'}`}
                            onVolumeChange={handleVolumeChange}
                            onLoadedMetadata={handleLoaded}
                            onCanPlay={handleLoaded}
                            onError={handleLoaded}
                        />
                    )}
                    {isPdf && (
                        <iframe
                            key={url}
                            src={url}
                            title={fileName}
                            className="h-[70vh] min-h-80 w-full rounded-lg border-0 bg-white"
                            onLoad={handleLoaded}
                        />
                    )}
                    {isHtml && (
                        <iframe
                            key={url}
                            src={url}
                            title={fileName}
                            sandbox=""
                            referrerPolicy="no-referrer"
                            className="h-[70vh] min-h-80 w-full rounded-lg border-0 bg-white"
                            onLoad={handleLoaded}
                        />
                    )}
                    {isText && !textError && (
                        <pre className="max-h-[70vh] min-h-80 w-full overflow-auto rounded-lg border bg-background p-4 text-left font-mono text-xs leading-5 whitespace-pre-wrap break-words">
                            {textContent}
                        </pre>
                    )}
                    {(!isImage && !isAudio && !isVideo && !isPdf && !isHtml && (!isText || textError)) && (
                        <div className="flex flex-col items-center gap-4 py-6">
                            <div className="w-20 h-20 rounded-2xl bg-primary/5 flex items-center justify-center text-primary/60 border border-primary/10">
                                {isPdf ? <FileText className="w-10 h-10" /> : isCode ? <FileCode className="w-10 h-10" /> : <Paperclip className="w-10 h-10" />}
                            </div>
                            <div className="text-center">
                                <p className="text-sm text-muted-foreground">{textErrorMessage}</p>
                                <Button
                                    variant="link"
                                    className="text-primary mt-1 h-auto p-0"
                                    onClick={() => window.open(url, '_blank')}
                                >
                                    {t("ui.file.openInNewWindow")}
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {/* 底部操作 */}
                <div className="p-3 border-t border-border bg-muted/30 flex justify-end">
                    <Button
                        variant="default"
                        size="sm"
                        className="rounded-xl gap-2 text-xs"
                        onClick={() => window.open(url, '_blank')}
                    >
                        <Download className="h-3.5 w-3.5" />
                        {t("ui.file.browserDownload")}
                    </Button>
                </div>
            </motion.div>
        </AnimatePresence>
    );
}
