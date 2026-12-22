/** @jest-environment jsdom */
const mockPdf = {
    numPages: 2,
    getPage: jest.fn(async (n: number) => ({
        getTextContent: async () => ({
            items: [
                { str: `Page ${n} line one`, hasEOL: true },
                { str: "line two", hasEOL: false },
            ],
        }),
    })),
    destroy: jest.fn(),
};
jest.mock(
    "pdfjs-dist",
    () => ({
        getDocument: jest.fn(() => ({ promise: Promise.resolve(mockPdf) })),
    }),
    { virtual: true }
);

jest.mock(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    () => ({ WorkerMessageHandler: {} }),
    { virtual: true }
);

import { htmlText, readKnowledgeFile } from "./readKnowledgeFile";

const file = (name: string, body: string, type = "") => {
    const f = new File([body], name, { type });
    // jsdom's File lacks text()/arrayBuffer() in some versions.
    (f as any).text = async () => body;
    (f as any).arrayBuffer = async () => new ArrayBuffer(body.length);
    return f;
};

it("reads text formats as they are, tidied", async () => {
    expect(
        await readKnowledgeFile(file("notes.md", "# Title\r\n\r\nBody  "))
    ).toEqual({ type: "ok", text: "# Title\n\nBody" });
    expect(await readKnowledgeFile(file("data.csv", "a,b\n1,2"))).toEqual({
        type: "ok",
        text: "a,b\n1,2",
    });
});

it("reads HTML by its visible text", async () => {
    const html =
        "<html><head><style>p{}</style><script>alert(1)</script></head>" +
        "<body><h1>Dusk</h1><p>Painted in 1910.</p></body></html>";
    const result = await readKnowledgeFile(file("page.html", html));
    expect(result).toEqual({ type: "ok", text: "Dusk\nPainted in 1910." });
    expect(htmlText("<p>a</p><p>b</p>").trim()).toBe("a\nb");
});

it("reads PDFs page by page", async () => {
    const result = await readKnowledgeFile(file("book.pdf", "%PDF-"));
    expect(result).toEqual({
        type: "ok",
        text: "Page 1 line one\nline two\n\nPage 2 line one\nline two",
    });
    expect(mockPdf.destroy).toHaveBeenCalled();
});

it("refuses what it can't use", async () => {
    expect(
        await readKnowledgeFile(file("photo.png", "x", "image/png"))
    ).toEqual({ type: "unsupported" });
    expect(await readKnowledgeFile(file("blank.txt", "  \n "))).toEqual({
        type: "empty",
    });
    const big = file("big.txt", "x");
    Object.defineProperty(big, "size", { value: 16 * 1024 * 1024 });
    expect(await readKnowledgeFile(big)).toEqual({ type: "too-big" });
});
