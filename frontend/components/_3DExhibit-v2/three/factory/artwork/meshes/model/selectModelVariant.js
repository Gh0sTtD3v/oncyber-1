/** Select only authored derivatives; compressed variants need decoder support. */
export function selectModelVariant(
    files,
    {
        isMobile = false,
        compressedSupport = false,
        preferLowResolution = false,
        fromEdit = false,
    } = {}
) {
    if (!files) return;
    const lowFirst = isMobile || (preferLowResolution && !fromEdit);
    const low = [compressedSupport && files.low_compressed, files.low];
    // The 2048 KTX2 copy (newer uploads and backfilled models) is the high
    // file's textures, compressed: smaller to download and on the GPU.
    const high = [compressedSupport && files.high_compressed, files.high];
    return (lowFirst ? [...low, ...high] : [...high, ...low]).find(
        (url) => typeof url === "string" && url.trim().length > 0
    );
}
