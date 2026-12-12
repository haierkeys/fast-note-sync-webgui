/**
 * Excalidraw loads its canvas fonts from a CDN by default. Point it at our own
 * origin so self-hosted/offline deployments render text correctly. The fonts
 * are copied into public/fonts by the vite plugin in vite.config.ts.
 */
export function initExcalidrawAssets(): void {
    if (typeof window === "undefined") return;
    const target = window as Window & { EXCALIDRAW_ASSET_PATH?: string };
    if (!target.EXCALIDRAW_ASSET_PATH) {
        // Fonts live under /static/fonts so the existing Fast Note Sync
        // static route (and its pre-compressed .br/.gz handling) serves them.
        target.EXCALIDRAW_ASSET_PATH = new URL(
            "static/",
            new URL(import.meta.env.BASE_URL, window.location.origin),
        ).toString();
    }
}

initExcalidrawAssets();
