import ExcalidrawViewer from "./excalidraw-viewer";

// Fenced ```excalidraw blocks contain a plain JSON scene (and occasionally
// inline dataURL files), so no vault attachment resolution is needed.
const noFileUrl = () => null;

export default function ExcalidrawBlock({ code }: { code: string }) {
    return (
        <div className="my-4">
            <ExcalidrawViewer
                content={code}
                resolveFileUrl={noFileUrl}
                autoHeight
                compact
            />
        </div>
    );
}
