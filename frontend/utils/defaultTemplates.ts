// Cyber Warehouse, used by /brand, is an approved free starter.
// Older catalog records do not yet include its free tag.
export function withDefaultTemplateTags<
    T extends { slug: string; tag: string[] }
>(room: T): T {
    // Both live and cached catalog entries can be missing tags.
    const tags = Array.isArray(room.tag) ? room.tag : [];
    if (room.slug === "cyberwarehouse" && !tags.includes("free"))
        return { ...room, tag: [...tags, "free"] };
    return tags === room.tag ? room : { ...room, tag: tags };
}
