export const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024;

export type DecodeTextPreviewResult =
    | { ok: true; text: string }
    | { ok: false; reason: "too_large" | "binary" };

/**
 * 将二进制缓冲区按 UTF-8 解码为文本，超过大小限制或包含明显二进制数据时拒绝内联预览。
 */
export function decodeTextPreviewBuffer(
    buffer: ArrayBuffer,
    maxBytes: number = MAX_TEXT_PREVIEW_BYTES
): DecodeTextPreviewResult {
    if (buffer.byteLength > maxBytes) {
        return { ok: false, reason: "too_large" };
    }

    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === 0) {
            return { ok: false, reason: "binary" };
        }
    }

    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (text.length === 0) {
        return { ok: true, text: "" };
    }

    let replacementCount = 0;
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 0xfffd) {
            replacementCount++;
        }
    }

    if (replacementCount >= 16 || replacementCount / text.length > 0.05) {
        return { ok: false, reason: "binary" };
    }

    return { ok: true, text };
}
