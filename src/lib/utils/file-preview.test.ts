import { describe, expect, it } from "vitest";
import { decodeTextPreviewBuffer, MAX_TEXT_PREVIEW_BYTES } from "./file-preview";

describe("file-preview utils", () => {
    it("正确解码 UTF-8 文本并保留内容", () => {
        const source = "你好，世界\n{\"status\": false, \"code\": 123}\n";
        const buf = new TextEncoder().encode(source).buffer;
        expect(decodeTextPreviewBuffer(buf)).toEqual({ ok: true, text: source });
        expect(decodeTextPreviewBuffer(new ArrayBuffer(0))).toEqual({ ok: true, text: "" });
    });

    it("超过大小上限时拒绝解码", () => {
        const big = new Uint8Array(MAX_TEXT_PREVIEW_BYTES + 1);
        expect(decodeTextPreviewBuffer(big.buffer)).toEqual({ ok: false, reason: "too_large" });
    });

    it("包含空字节或大量非 UTF-8 字节时识别为二进制", () => {
        const withNull = new Uint8Array([0x61, 0x00, 0x62]);
        expect(decodeTextPreviewBuffer(withNull.buffer)).toEqual({ ok: false, reason: "binary" });

        const invalidUtf8 = new Uint8Array(40).fill(0xff);
        expect(decodeTextPreviewBuffer(invalidUtf8.buffer)).toEqual({ ok: false, reason: "binary" });
    });
});
