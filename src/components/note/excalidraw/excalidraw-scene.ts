import { decompressFromBase64 } from "lz-string";
import { MAX_EXCALIDRAW_NOTE_CHARS, MAX_INLINE_DATA_URL_CHARS } from "./excalidraw-url";

/**
 * Minimal Excalidraw scene shape used by the read-only viewer.
 * Kept structurally compatible with @excalidraw/excalidraw's
 * ExcalidrawInitialDataState / BinaryFileData without importing the
 * (heavy) editor types into the initial bundle.
 */
export interface ExcalidrawFileData {
    id: string;
    mimeType: string;
    dataURL: string;
    created: number;
    lastRetrieved: number;
}

export interface ExcalidrawScene {
    type: "excalidraw";
    version: number;
    source: string;
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, ExcalidrawFileData>;
}

export interface ParsedExcalidrawNote {
    scene: ExcalidrawScene;
    /** fileId -> vault path, parsed from "## Embedded Files". */
    embeddedFiles: Record<string, string>;
}

export interface HydrateEmbeddedFilesOptions {
    signal?: AbortSignal;
    maxBytes?: number;
}

const MAX_ELEMENTS = 10_000;
const MAX_EMBEDDED_FILES = 200;
const MAX_FILES = 200;
const MAX_COMPRESSED_CHARS = 4 * 1024 * 1024;
const MAX_DECOMPRESSED_CHARS = 20 * 1024 * 1024;
const MAX_JSON_CHARS = 20 * 1024 * 1024;
const MAX_TOTAL_EMBEDDED_BYTES = 50 * 1024 * 1024;
const MAX_CONCURRENT_FILE_FETCHES = 4;
const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024;

const IMAGE_FILE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const DRAWING_FENCE_RE = /```(compressed-json|json)[^\n]*\n([\s\S]*?)```/gi;
const DRAWING_HEADING_RE = /^#{1,3}\s+Drawing\s*$/im;
const SECTION_END_RE = /^#{1,3}\s*(?:Element Links|Embedded Files|Drawing|Text Elements)\s*$/im;
const EMBEDDED_FILE_LINE_RE = /^([A-Za-z0-9_-]{8})\s*:\s*(.+?)\s*$/;
const TEXT_ELEMENT_REF_RE = /^(.*?)\s*\^([A-Za-z0-9_-]{8})\s*$/;

const MIME_BY_EXTENSION: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
    bmp: "image/bmp",
    avif: "image/avif",
};

/**
 * Whether a vault path should be rendered by the Excalidraw viewer.
 * The Obsidian Excalidraw plugin stores drawings as `*.excalidraw.md`
 * (and can also use a plain `*.excalidraw` JSON file).
 */
export function isExcalidrawPath(path?: string): boolean {
    if (!path) return false;
    const lower = path.toLowerCase();
    return lower.endsWith(".excalidraw.md") || lower.endsWith(".excalidraw");
}

/**
 * Parse a `.excalidraw.md` note (or a plain `.excalidraw` JSON document).
 * Returns null when the content does not contain a drawing scene.
 */
export function parseExcalidrawNote(source: string): ParsedExcalidrawNote | null {
    if (!source || source.length > MAX_EXCALIDRAW_NOTE_CHARS) return null;
    const normalized = source.replace(/\r\n?/g, "\n");

    // Plain `.excalidraw` file: the whole document is a scene.
    const direct = parseScene(normalized);
    if (direct) return { scene: direct, embeddedFiles: {} };

    // Prefer the fence that follows "## Drawing"; fall back to scanning
    // the whole note so hand-authored or partially trimmed files still work.
    const heading = normalized.match(DRAWING_HEADING_RE);
    const scopes = heading ? [normalized.slice(heading.index ?? 0), normalized] : [normalized];

    for (const scope of scopes) {
        const fence = findDrawingFence(scope);
        if (!fence) continue;

        const json = fence.lang === "compressed-json" ? decompressCompressedJson(fence.body) : fence.body;
        if (!json) continue;

        const scene = parseScene(json);
        if (!scene) continue;

        mergeTextElements(scene, normalized);
        return { scene, embeddedFiles: parseEmbeddedFiles(normalized) };
    }

    return null;
}

/**
 * Fetch the attachments referenced by "## Embedded Files" and turn them into
 * Excalidraw BinaryFileData entries. The Obsidian plugin removes `scene.files`
 * when saving and only keeps the id -> [[path]] mapping, so without this step
 * every embedded image would be blank in the web viewer.
 */
export async function hydrateEmbeddedFiles(
    scene: ExcalidrawScene,
    embeddedFiles: Record<string, string>,
    resolveUrl: (path: string) => string | null,
    options: HydrateEmbeddedFilesOptions = {},
): Promise<ExcalidrawFileData[]> {
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_FILE_BYTES;
    const jobs: Array<() => Promise<ExcalidrawFileData | null>> = [];

    for (const [id, path] of Object.entries(embeddedFiles)) {
        if (scene.files[id]?.dataURL) continue;
        const url = resolveUrl(path);
        if (!url) continue;
        jobs.push(() => loadFileData(id, path, url, maxBytes, options.signal));
    }

    if (jobs.length === 0) return [];

    const files: ExcalidrawFileData[] = [];
    let index = 0;
    let totalBytes = 0;
    let stopped = false;

    const worker = async () => {
        while (!stopped) {
            const current = index++;
            if (current >= jobs.length) return;

            const file = await jobs[current]();
            if (!file) continue;

            totalBytes += file.dataURL.length;
            if (totalBytes > MAX_TOTAL_EMBEDDED_BYTES) {
                stopped = true;
                return;
            }
            files.push(file);
        }
    };

    await Promise.all(
        Array.from(
            { length: Math.min(MAX_CONCURRENT_FILE_FETCHES, jobs.length) },
            () => worker(),
        ),
    );

    return files;
}

function findDrawingFence(text: string): { lang: string; body: string } | null {
    for (const match of text.matchAll(DRAWING_FENCE_RE)) {
        const lang = match[1].toLowerCase();
        const body = match[2];
        if (body.length > (lang === "compressed-json" ? MAX_COMPRESSED_CHARS : MAX_JSON_CHARS)) continue;
        if (lang === "compressed-json") return { lang, body };
        // A plain json fence must actually contain an Excalidraw scene;
        // otherwise it may just be a code sample in the note.
        if (/"type"\s*:\s*"excalidraw"/.test(body)) return { lang, body };
    }
    return null;
}

function decompressCompressedJson(body: string): string | null {
    try {
        // The plugin chunks the base64 payload with blank lines every 256
        // characters, so all whitespace must be removed before decoding.
        const cleaned = body.replace(/\s+/g, "");
        if (!cleaned || cleaned.length > MAX_COMPRESSED_CHARS) return null;
        const result = decompressFromBase64(cleaned);
        if (typeof result !== "string" || result.length === 0 || result.length > MAX_DECOMPRESSED_CHARS) {
            return null;
        }
        return result;
    } catch {
        return null;
    }
}

function parseScene(text: string): ExcalidrawScene | null {
    const trimmed = text.trim();
    if (!trimmed.startsWith("{") || trimmed.length > MAX_JSON_CHARS) return null;

    let raw: Record<string, unknown>;
    try {
        const parsed: unknown = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        raw = parsed as Record<string, unknown>;
    } catch {
        return null;
    }

    if (raw.type !== "excalidraw" || !Array.isArray(raw.elements)) return null;

    const rawElements = raw.elements.slice(0, MAX_ELEMENTS);

    return {
        type: "excalidraw",
        version: typeof raw.version === "number" ? raw.version : 2,
        source: typeof raw.source === "string" ? raw.source : "fast-note-sync",
        elements: rawElements.filter(isElement),
        appState: sanitizeAppState(raw.appState),
        files: sanitizeFiles(raw.files),
    };
}

function isElement(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const element = value as Record<string, unknown>;
    return typeof element.id === "string"
        && typeof element.type === "string"
        && element.isDeleted !== true;
}

function sanitizeAppState(value: unknown): Record<string, unknown> {
    const source = value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
    const appState: Record<string, unknown> = {};

    if (typeof source.viewBackgroundColor === "string") {
        appState.viewBackgroundColor = source.viewBackgroundColor.slice(0, 32);
    }
    if (typeof source.gridSize === "number" || source.gridSize === null) {
        appState.gridSize = source.gridSize;
    }
    if (source.theme === "light" || source.theme === "dark") {
        appState.theme = source.theme;
    }
    if (typeof source.gridModeEnabled === "boolean") {
        appState.gridModeEnabled = source.gridModeEnabled;
    }

    return appState;
}

function sanitizeFiles(value: unknown): Record<string, ExcalidrawFileData> {
    const files: Record<string, ExcalidrawFileData> = Object.create(null) as Record<string, ExcalidrawFileData>;
    if (!value || typeof value !== "object" || Array.isArray(value)) return files;

    const ids = Object.keys(value as Record<string, unknown>).slice(0, MAX_FILES);
    for (const id of ids) {
        if (id === "__proto__" || id === "constructor" || id === "prototype") continue;

        const rawFile = (value as Record<string, unknown>)[id];
        if (!rawFile || typeof rawFile !== "object" || Array.isArray(rawFile)) continue;
        const file = rawFile as Record<string, unknown>;
        if (typeof file.dataURL !== "string" || !file.dataURL.startsWith("data:")) continue;
        if (file.dataURL.length > MAX_INLINE_DATA_URL_CHARS) continue;

        files[id] = {
            id,
            mimeType: typeof file.mimeType === "string" ? file.mimeType : mimeFromDataURL(file.dataURL),
            dataURL: file.dataURL,
            created: typeof file.created === "number" ? file.created : Date.now(),
            lastRetrieved: typeof file.lastRetrieved === "number" ? file.lastRetrieved : Date.now(),
        };
    }

    return files;
}

function parseEmbeddedFiles(markdown: string): Record<string, string> {
    const heading = markdown.match(/^#{1,3}\s*Embedded Files\s*$/im);
    if (!heading) return {};

    const section = sliceSection(markdown, (heading.index ?? 0) + heading[0].length);
    const embedded: Record<string, string> = Object.create(null) as Record<string, string>;
    let count = 0;

    for (const line of section.split("\n")) {
        const match = line.match(EMBEDDED_FILE_LINE_RE);
        if (!match) continue;

        const id = match[1];
        const target = normalizeEmbeddedTarget(match[2]);
        if (!target) continue;
        if (!isDirectFileUrl(target) && !IMAGE_FILE_RE.test(target)) continue;

        embedded[id] = target;
        count++;
        if (count >= MAX_EMBEDDED_FILES) break;
    }

    return embedded;
}

function sliceSection(markdown: string, start: number): string {
    const rest = markdown.slice(start);
    const end = rest.search(SECTION_END_RE);
    return end >= 0 ? rest.slice(0, end) : rest;
}

function extractWikiTarget(value: string): string | null {
    const match = value.trim().match(/^!?\[\[([^\]]+)\]\]/);
    if (!match) return null;

    const target = match[1]
        .split("|")[0]
        .split("#")[0]
        .trim();
    return target || null;
}

/**
 * "## Embedded Files" normally stores `[[vault/path]]`. The share service
 * rewrites those targets to authorized /api/share/file?... URLs, so accept
 * both forms here.
 */
function normalizeEmbeddedTarget(value: string): string | null {
    const wiki = extractWikiTarget(value);
    if (wiki) return wiki;

    // Drop the optional Excalidraw color map after a URL.
    const raw = value.trim().replace(/\s+\{.*$/, "");
    if (!raw) return null;
    if (raw.startsWith("data:") && raw.length > MAX_INLINE_DATA_URL_CHARS) return null;
    if (isDirectFileUrl(raw)) return raw;
    return null;
}

function isDirectFileUrl(value: string): boolean {
    return /^(https?:)?\/\//i.test(value)
        || value.startsWith("/")
        || value.startsWith("data:");
}

/**
 * "## Text Elements" is the source of truth for text edited after the JSON
 * was serialized. Merge it into the scene before rendering so renames and
 * link updates are not stale. Only text elements are touched.
 */
function mergeTextElements(scene: ExcalidrawScene, markdown: string): void {
    const heading = markdown.match(/^#{1,3}\s*Text Elements\s*$/im);
    if (!heading) return;

    const section = sliceSection(markdown, (heading.index ?? 0) + heading[0].length);
    const texts = new Map<string, string>();
    let buffer: string[] = [];

    for (const line of section.split("\n")) {
        // The plugin appends the element id to the last line of the text
        // block (`Some text ^abcdefgh`), but hand-edited files sometimes put
        // the id on its own line. Handle both.
        const ref = line.match(TEXT_ELEMENT_REF_RE);
        if (!ref) {
            buffer.push(line);
            continue;
        }

        const text = cleanTextElementText([...buffer, ref[1]].join("\n"));
        if (text) texts.set(ref[2], text);
        buffer = [];
    }

    if (texts.size === 0) return;

    for (const element of scene.elements) {
        if (element.type !== "text" || typeof element.id !== "string") continue;
        const text = texts.get(element.id);
        if (text === undefined) continue;
        element.rawText = text;
        element.text = text;
    }
}

function cleanTextElementText(value: string): string {
    return value
        .replace(/^\s*%%\s*\n?/, "")
        .replace(/\n?\s*%%\s*$/, "")
        .trim();
}

async function loadFileData(
    id: string,
    path: string,
    url: string,
    maxBytes: number,
    signal?: AbortSignal,
): Promise<ExcalidrawFileData | null> {
    try {
        const response = await fetch(url, { cache: "no-store", signal });
        if (!response.ok) return null;

        const contentLength = response.headers.get("content-length");
        if (contentLength) {
            const length = Number(contentLength);
            if (Number.isFinite(length) && length > maxBytes) return null;
        }

        const blob = await response.blob();
        if (blob.size === 0 || blob.size > maxBytes) return null;

        return {
            id,
            mimeType: blob.type || mimeFromPath(path),
            dataURL: await blobToDataURL(blob),
            created: Date.now(),
            lastRetrieved: Date.now(),
        };
    } catch {
        return null;
    }
}

function blobToDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === "string") resolve(reader.result);
            else reject(new Error("Unexpected FileReader result"));
        };
        reader.onerror = () => reject(reader.error ?? new Error("Failed to read attachment"));
        reader.readAsDataURL(blob);
    });
}

function mimeFromPath(path: string): string {
    const extension = path.split(".").pop()?.toLowerCase() ?? "";
    return MIME_BY_EXTENSION[extension] ?? "application/octet-stream";
}

function mimeFromDataURL(dataURL: string): string {
    const match = dataURL.match(/^data:([^;,]+)[;,]?/);
    return match?.[1] ?? "application/octet-stream";
}
