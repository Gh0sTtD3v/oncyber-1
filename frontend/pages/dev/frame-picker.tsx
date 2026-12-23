// tokens-ok-file: dev fixture.
import { useState } from "react";
import { ArtworkFramePicker } from "@features/studio/EditWorldMenu/AddAsset/EditAsset/EditArtwork/ArtworkFrameColor/ArtworkFramePicker";
import type { ArtworkFrame } from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";

/** The Studio frame picker on its own, for checking its states. */
export default function FramePickerPreview() {
    const [frame, setFrame] = useState<ArtworkFrame | null>(null);
    const [color, setColor] = useState("#141414");
    return (
        <div
            style={{
                minHeight: "100vh",
                background: "#0e0f12",
                padding: 24,
            }}
        >
            <div
                style={{
                    width: 300,
                    padding: 16,
                    borderRadius: 16,
                    background: "#1a1b1f",
                }}
            >
                <ArtworkFramePicker
                    allowGallery
                    allowSquare
                    hasLabelText
                    value={color}
                    frame={frame}
                    onChange={setColor}
                    onFrameChange={(next, nextColor) => {
                        setFrame(next);
                        setColor(nextColor);
                    }}
                />
            </div>
        </div>
    );
}

export function getServerSideProps() {
    return process.env.NODE_ENV === "development"
        ? { props: {} }
        : { notFound: true };
}
