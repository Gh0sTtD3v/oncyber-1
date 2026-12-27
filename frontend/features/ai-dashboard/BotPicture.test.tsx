/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";

const mockUpload = jest.fn();
jest.mock("@utils/factory/httpPinata", () => ({
    uploadFile: (...a: any[]) => mockUpload(...a),
}));
jest.mock("@components/context/I18nContext", () => ({
    tx: (s: string) => s,
}));

import { BotPicture } from "./BotPicture";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onSave = jest.fn();

function render(picture = "") {
    act(() => root.render(<BotPicture picture={picture} onSave={onSave} />));
}

async function pick(file: File) {
    const input = host.querySelector("input[type=file]") as HTMLInputElement;
    Object.defineProperty(input, "files", {
        value: [file],
        configurable: true,
    });
    await act(async () => {
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
}

beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    onSave.mockClear();
    mockUpload.mockReset();
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

it("uploads a picture to Pinata and saves its gateway address", async () => {
    mockUpload.mockResolvedValue({ IpfsHash: "QmPic000000000000000000000" });
    render();
    await pick(new File(["x"], "pip.png", { type: "image/png" }));
    expect(onSave).toHaveBeenCalledWith(
        "https://cyber.mypinata.cloud/ipfs/QmPic000000000000000000000"
    );
});

it("refuses other files and says when an upload fails", async () => {
    render();
    await pick(new File(["x"], "notes.txt", { type: "text/plain" }));
    expect(mockUpload).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Choose an image file.");
    mockUpload.mockRejectedValue(new Error("network"));
    await pick(new File(["x"], "pip.png", { type: "image/png" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Couldn't upload the picture.");
});

it("removes the picture", () => {
    render("https://cyber.mypinata.cloud/ipfs/QmPic000000000000000000000");
    const remove = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent === "Remove"
    )!;
    act(() => remove.click());
    expect(onSave).toHaveBeenCalledWith("");
});
