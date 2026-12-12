/**
 * Shared limits and URL allowlists for Excalidraw assets.
 *
 * Embedded files normally resolve to vault paths, but shared notes are rewritten
 * by the server to same-origin share URLs. Never fetch arbitrary external URLs
 * from note content: a malicious drawing could otherwise make the viewer's
 * browser probe internal services or leak the viewer's IP.
 */
export const MAX_EXCALIDRAW_NOTE_CHARS = 20 * 1024 * 1024;
export const MAX_INLINE_DATA_URL_CHARS = 8 * 1024 * 1024;

export const EXCALIDRAW_PRIVATE_ASSET_PATHS = ["/api/file"] as const;
export const EXCALIDRAW_SHARE_ASSET_PATHS = ["/api/share/file"] as const;

export function isAllowedExcalidrawAssetUrl(raw: string, allowedPaths: readonly string[]): boolean {
    if (!raw) return false;

    if (raw.startsWith("data:")) {
        return /^data:image\//i.test(raw) && raw.length <= MAX_INLINE_DATA_URL_CHARS;
    }

    // Protocol-relative and backslash-prefixed paths can be interpreted as
    // cross-origin by browsers; reject them before URL normalization.
    if (raw.startsWith("//") || raw.startsWith("\\")) return false;

    let url: URL;
    try {
        url = new URL(raw, window.location.origin);
    } catch {
        return false;
    }

    if (url.origin !== window.location.origin) return false;
    return allowedPaths.includes(url.pathname);
}

export function isSafeExternalLink(raw: string): boolean {
    let url: URL;
    try {
        url = new URL(raw, window.location.origin);
    } catch {
        return false;
    }
    return url.protocol === "http:"
        || url.protocol === "https:"
        || url.protocol === "mailto:";
}
