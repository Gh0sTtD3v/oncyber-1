/**
 * A knowledge file's text, read in the browser so only text is sent to the
 * server: plain text formats as they are, HTML by its visible text, PDF
 * through pdf.js (loaded only when a PDF is picked). Browser only.
 */
import { knowledgeText } from "./knowledge";

const TEXT = [".txt", ".md", ".csv", ".tsv", ".json", ".log"];
const HTML = [".html", ".htm"];
const PDF = [".pdf"];

/** For the file picker. */
export const KNOWLEDGE_ACCEPT = [...TEXT, ...HTML, ...PDF].join(",");

/** Larger files aren't read (a PDF's text is far smaller than the file). */
export const KNOWLEDGE_FILE_BYTES = 15 * 1024 * 1024;

export type ReadResult =
    | { type: "ok"; text: string }
    | { type: "unsupported" | "too-big" | "empty" | "unreadable" };

function kind(file: File): "text" | "html" | "pdf" | null {
    const name = file.name.toLowerCase();
    const ext = name.slice(name.lastIndexOf("."));
    if (TEXT.includes(ext)) return "text";
    if (HTML.includes(ext)) return "html";
    if (PDF.includes(ext)) return "pdf";
    if (file.type === "application/pdf") return "pdf";
    if (file.type === "text/html") return "html";
    if (file.type.startsWith("text/")) return "text";
    return null;
}

/** HTML's readable text, without scripts and styles. */
export function htmlText(html: string): string {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("script, style, noscript, template").forEach((n) =>
        n.remove()
    );
    // Block elements end lines, so paragraphs don't run together.
    doc.querySelectorAll("p, div, li, h1, h2, h3, h4, h5, h6, br, tr").forEach(
        (n) => n.append("\n")
    );
    return doc.body?.textContent ?? "";
}

async function pdfText(file: File): Promise<string> {
    const pdfjs = await import("pdfjs-dist");
    // pdf.js's worker code, run in the page: a few files read once in
    // Studio don't need a separate worker (and its URL a bundler must ship).
    const g = globalThis as any;
    if (!g.pdfjsWorker)
        g.pdfjsWorker = await import(
            // @ts-ignore: no type declarations for the worker build.
            "pdfjs-dist/build/pdf.worker.min.mjs"
        );
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() })
        .promise;
    const pages: string[] = [];
    try {
        for (let n = 1; n <= pdf.numPages; n++) {
            const page = await pdf.getPage(n);
            const content = await page.getTextContent();
            pages.push(
                content.items
                    .map((item: any) =>
                        typeof item.str === "string"
                            ? item.str + (item.hasEOL ? "\n" : "")
                            : ""
                    )
                    .join("")
            );
            // Enough already: the rest would be cut anyway.
            if (pages.join("\n\n").length > 250_000) break;
        }
    } finally {
        pdf.destroy?.();
    }
    return pages.join("\n\n");
}

export async function readKnowledgeFile(file: File): Promise<ReadResult> {
    const type = kind(file);
    if (!type) return { type: "unsupported" };
    if (file.size > KNOWLEDGE_FILE_BYTES) return { type: "too-big" };
    try {
        const raw =
            type === "pdf"
                ? await pdfText(file)
                : type === "html"
                ? htmlText(await file.text())
                : await file.text();
        const text = knowledgeText(raw);
        return text ? { type: "ok", text } : { type: "empty" };
    } catch (error) {
        console.warn("[ai-knowledge] could not read", file.name, error);
        return { type: "unreadable" };
    }
}
