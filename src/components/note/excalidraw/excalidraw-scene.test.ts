import { compressToBase64 } from "lz-string";
import { describe, expect, it } from "vitest";
import { hydrateEmbeddedFiles, isExcalidrawPath, parseExcalidrawNote } from "./excalidraw-scene";
import { MAX_EXCALIDRAW_NOTE_CHARS } from "./excalidraw-url";

function scene(elements: unknown[], files: Record<string, unknown> = {}) {
    return {
        type: "excalidraw",
        version: 2,
        source: "https://excalidraw.com",
        elements,
        appState: { viewBackgroundColor: "#ffffff", gridSize: null, theme: "light" },
        files,
    };
}

function compressedMarkdown(source: unknown): string {
    const json = JSON.stringify(source);
    const compressed = compressToBase64(json).replace(/(.{256})/g, "$1\n\n");
    return `---
excalidraw-plugin: parsed
tags: [excalidraw]
---

# Excalidraw Data

## Text Elements

## Drawing
\`\`\`compressed-json
${compressed}
\`\`\`
%%
`;
}

describe("isExcalidrawPath", () => {
    it("recognizes the Obsidian Excalidraw file names", () => {
        expect(isExcalidrawPath("Drawings/Architecture.excalidraw.md")).toBe(true);
        expect(isExcalidrawPath("Drawings/Architecture.excalidraw")).toBe(true);
        expect(isExcalidrawPath("Notes/Architecture.md")).toBe(false);
        expect(isExcalidrawPath(undefined)).toBe(false);
    });
});

describe("parseExcalidrawNote", () => {
    it("decompresses the plugin's compressed-json fence", () => {
        const parsed = parseExcalidrawNote(compressedMarkdown(scene([
            { id: "rect-1", type: "rectangle", x: 0, y: 0, width: 100, height: 60, isDeleted: false },
            { id: "deleted-1", type: "rectangle", isDeleted: true },
        ])));

        expect(parsed).not.toBeNull();
        expect(parsed?.scene.elements).toHaveLength(1);
        expect(parsed?.scene.elements[0].id).toBe("rect-1");
        expect(parsed?.scene.appState.viewBackgroundColor).toBe("#ffffff");
    });

    it("parses an uncompressed json fence", () => {
        const source = scene([{ id: "ellipse-1", type: "ellipse" }]);
        const markdown = `# Excalidraw Data\n\n## Drawing\n\`\`\`json\n${JSON.stringify(source)}\n\`\`\`\n`;

        const parsed = parseExcalidrawNote(markdown);
        expect(parsed?.scene.elements).toHaveLength(1);
        expect(parsed?.scene.elements[0].type).toBe("ellipse");
    });

    it("parses a plain .excalidraw JSON document", () => {
        const parsed = parseExcalidrawNote(JSON.stringify(scene([
            { id: "diamond-1", type: "diamond" },
        ])));
        expect(parsed?.scene.elements).toHaveLength(1);
        expect(parsed?.embeddedFiles).toEqual({});
    });

    it("reads Embedded Files and merges Text Elements", () => {
        const source = scene([
            { id: "abcdefgh", type: "text", text: "Old", rawText: "Old" },
        ]);
        const compressed = compressToBase64(JSON.stringify(source)).replace(/(.{256})/g, "$1\n\n");
        const markdown = `# Excalidraw Data\n\n## Text Elements\n\nUpdated text ^abcdefgh\n\n## Embedded Files\n12345678: [[assets/photo.png]]\n\n## Drawing\n\`\`\`compressed-json\n${compressed}\n\`\`\`\n`;

        const parsed = parseExcalidrawNote(markdown);
        expect(parsed?.embeddedFiles).toEqual({ "12345678": "assets/photo.png" });
        expect(parsed?.scene.elements[0].text).toBe("Updated text");
        expect(parsed?.scene.elements[0].rawText).toBe("Updated text");
    });

    it("accepts authorized share URLs in Embedded Files", () => {
        const source = scene([{ id: "image001", type: "image", fileId: "12345678" }]);
        const compressed = compressToBase64(JSON.stringify(source)).replace(/(.{256})/g, "$1\n\n");
        const shareUrl = "/api/share/file?id=1&share_token=abc&path=assets%2Fphoto.svg";
        const markdown = `# Excalidraw Data\n\n## Embedded Files\n12345678: ${shareUrl}\n\n## Drawing\n\`\`\`compressed-json\n${compressed}\n\`\`\`\n`;

        const parsed = parseExcalidrawNote(markdown);
        expect(parsed?.embeddedFiles).toEqual({ "12345678": shareUrl });
    });

    it("returns null for content without a drawing", () => {
        expect(parseExcalidrawNote("# Just a note\n\nhello")).toBeNull();
    });

    it("rejects notes above the size limit", () => {
        expect(parseExcalidrawNote("x".repeat(MAX_EXCALIDRAW_NOTE_CHARS + 1))).toBeNull();
    });

    it("ignores dangerous file keys", () => {
        const raw = `{"type":"excalidraw","version":2,"elements":[],"appState":{},"files":{"__proto__":{"dataURL":"data:image/png;base64,AA"},"ok":{"dataURL":"data:image/png;base64,BB"}}}`;
        const parsed = parseExcalidrawNote(raw);

        expect(parsed?.scene.files.ok).toBeTruthy();
        expect(Object.keys(parsed?.scene.files ?? {})).not.toContain("__proto__");
    });
});

describe("hydrateEmbeddedFiles", () => {
    it("fetches mapped attachments and converts them to data URLs", async () => {
        const parsed = parseExcalidrawNote(compressedMarkdown(scene([
            { id: "img-1", type: "image", fileId: "12345678" },
        ])));
        expect(parsed).not.toBeNull();

        const originalFetch = globalThis.fetch;
        globalThis.fetch = (async () => new Response(new Blob(["png-bytes"], { type: "image/png" }), {
            status: 200,
            headers: { "Content-Type": "image/png" },
        })) as typeof fetch;

        try {
            const files = await hydrateEmbeddedFiles(
                parsed!.scene,
                { "12345678": "assets/photo.png" },
                path => `https://example.test/${path}`,
            );

            expect(files).toHaveLength(1);
            expect(files[0].id).toBe("12345678");
            expect(files[0].mimeType).toContain("image/png");
            expect(files[0].dataURL.startsWith("data:image/png")).toBe(true);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });
});
