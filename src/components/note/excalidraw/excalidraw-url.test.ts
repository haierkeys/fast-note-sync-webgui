import { describe, expect, it } from "vitest";
import {
    EXCALIDRAW_PRIVATE_ASSET_PATHS,
    EXCALIDRAW_SHARE_ASSET_PATHS,
    isAllowedExcalidrawAssetUrl,
    isSafeExternalLink,
} from "./excalidraw-url";

describe("isAllowedExcalidrawAssetUrl", () => {
    it("allows authorized same-origin API URLs", () => {
        expect(isAllowedExcalidrawAssetUrl("/api/file?vault=V&path=a.png", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(true);
        expect(isAllowedExcalidrawAssetUrl(`${window.location.origin}/api/file?path=a.png`, EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(true);
        expect(isAllowedExcalidrawAssetUrl("/api/share/file?id=1&share_token=x", EXCALIDRAW_SHARE_ASSET_PATHS)).toBe(true);
    });

    it("rejects external, protocol-relative and wrong API paths", () => {
        expect(isAllowedExcalidrawAssetUrl("https://evil.example/a.png", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(false);
        expect(isAllowedExcalidrawAssetUrl("//evil.example/a.png", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(false);
        expect(isAllowedExcalidrawAssetUrl("/api/admin/config", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(false);
        expect(isAllowedExcalidrawAssetUrl("/api/share/file?id=1", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(false);
        expect(isAllowedExcalidrawAssetUrl("/api/file?path=a.png", EXCALIDRAW_SHARE_ASSET_PATHS)).toBe(false);
    });

    it("allows bounded image data URLs only", () => {
        expect(isAllowedExcalidrawAssetUrl("data:image/png;base64,AAAA", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(true);
        expect(isAllowedExcalidrawAssetUrl("data:text/html;base64,AAAA", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(false);
        expect(isAllowedExcalidrawAssetUrl("javascript:alert(1)", EXCALIDRAW_PRIVATE_ASSET_PATHS)).toBe(false);
    });
});

describe("isSafeExternalLink", () => {
    it("allows http, https and mailto", () => {
        expect(isSafeExternalLink("https://example.com")).toBe(true);
        expect(isSafeExternalLink("http://example.com")).toBe(true);
        expect(isSafeExternalLink("mailto:a@example.com")).toBe(true);
    });

    it("blocks script and local schemes", () => {
        expect(isSafeExternalLink("javascript:alert(1)")).toBe(false);
        expect(isSafeExternalLink("data:text/html,<script>alert(1)</script>")).toBe(false);
        expect(isSafeExternalLink("file:///etc/passwd")).toBe(false);
    });
});
