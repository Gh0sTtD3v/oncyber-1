/** @jest-environment jsdom */
import { isGamePhoto, photoRequest } from "./gamePhoto";

class Pixels {
    width = 640;
    height = 360;
    close = jest.fn();
}
const drawImage = jest.fn();
const clicked = jest.fn();
const inbox = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: jest.fn(),
    close: jest.fn(),
};

const original = {
    MessageChannel: globalThis.MessageChannel,
    ImageBitmap: globalThis.ImageBitmap,
};
const originalURLs = {
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
};

beforeEach(() => {
    jest.useFakeTimers();
    Object.assign(globalThis, {
        MessageChannel: class {
            port1 = inbox;
            port2 = {};
        },
        ImageBitmap: Pixels,
    });
    URL.createObjectURL = jest.fn(() => "blob:trusted");
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
        drawImage,
    } as any);
    jest.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
        (done) => done(new Blob(["image"], { type: "image/png" }))
    );
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
        function (this: HTMLAnchorElement) {
            clicked(this.download, this.href);
        }
    );
});
afterEach(() => {
    jest.runAllTimers();
    jest.useRealTimers();
    Object.assign(globalThis, original);
    Object.assign(URL, originalURLs);
    jest.restoreAllMocks();
    jest.clearAllMocks();
});

test("only the exact photo action opts in", () => {
    expect(isGamePhoto({ id: "gallery", label: "Take a photo" })).toBe(false);
    expect(isGamePhoto({ id: "photo", label: "Photo album" })).toBe(false);
    expect(isGamePhoto({ id: "photo", label: "Take a photo" })).toBe(true);
});

test("one click offers one bounded bitmap, encoded by the page", () => {
    const { cancel } = photoRequest("Luna Luna 1987");
    const data = new Pixels();
    inbox.onmessage!({ data });
    expect(drawImage).toHaveBeenCalledWith(data, 0, 0);
    expect(data.close).toHaveBeenCalledTimes(1);
    expect(clicked).toHaveBeenCalledWith(
        expect.stringMatching(/^Luna-Luna-1987-\d+\.png$/),
        "blob:trusted"
    );
    expect(inbox.postMessage).toHaveBeenCalledWith(true);
    expect(inbox.onmessage).toBeNull();
    cancel();
    expect(inbox.close).toHaveBeenCalledTimes(1);
    jest.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:trusted");
});

test("a frame cannot choose a URL, file contents or an oversized image", () => {
    for (const data of [
        "https://example.org",
        new Blob(["text"]),
        Object.assign(new Pixels(), { width: 0 }),
        Object.assign(new Pixels(), { height: 0 }),
        Object.assign(new Pixels(), { width: 8193 }),
        Object.assign(new Pixels(), { height: 8193 }),
        Object.assign(new Pixels(), { width: 8192, height: 4097 }),
    ]) {
        photoRequest("Game");
        inbox.onmessage!({ data });
        expect(inbox.postMessage).toHaveBeenLastCalledWith(false);
        if (data instanceof Pixels) expect(data.close).toHaveBeenCalledTimes(1);
    }
    expect(drawImage).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
});

test("a late encoding after timeout or navigation cannot download", () => {
    for (const navigate of [true, false]) {
        let finish: BlobCallback;
        jest.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementationOnce(
            (done) => {
                finish = done;
            }
        );
        const request = photoRequest("Game");
        inbox.onmessage!({ data: new Pixels() });
        if (navigate) request.cancel();
        else jest.advanceTimersByTime(7000);
        finish!(new Blob(["late"], { type: "image/png" }));
        expect(inbox.postMessage).toHaveBeenLastCalledWith(false);
    }
    expect(clicked).not.toHaveBeenCalled();
});

test("the exact pixel budget is allowed and invalid encodes are rejected", () => {
    photoRequest("Game");
    inbox.onmessage!({
        data: Object.assign(new Pixels(), { width: 8192, height: 4096 }),
    });
    expect(clicked).toHaveBeenCalledTimes(1);
    for (const blob of [
        null,
        new Blob([], { type: "image/png" }),
        new Blob(["wrong"], { type: "text/plain" }),
    ]) {
        jest.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementationOnce(
            (done) => done(blob)
        );
        photoRequest("Game");
        inbox.onmessage!({ data: new Pixels() });
        expect(inbox.postMessage).toHaveBeenLastCalledWith(false);
    }
    expect(clicked).toHaveBeenCalledTimes(1);
});

test("offscreen encoding can be canceled before its promise settles", async () => {
    const original = globalThis.OffscreenCanvas;
    try {
        Object.assign(globalThis, {
            OffscreenCanvas: class {
                getContext() {
                    return { drawImage };
                }
                async convertToBlob() {
                    return new Blob(["ok"], { type: "image/png" });
                }
            },
        });
        for (const cancel of [true, false]) {
            const request = photoRequest("Game");
            const data = new Pixels();
            inbox.onmessage!({ data });
            if (cancel) request.cancel();
            await Promise.resolve();
            expect(inbox.postMessage).toHaveBeenLastCalledWith(!cancel);
            expect(data.close).toHaveBeenCalledTimes(1);
        }
        expect(clicked).toHaveBeenCalledTimes(1);
    } finally {
        Object.assign(globalThis, { OffscreenCanvas: original });
    }
});
