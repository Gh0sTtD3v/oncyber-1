/** Jest stand-in: no worker in tests, so characters are made on the spot. */
export function createFigureMakerWorker(): Worker | null {
    return null;
}

export function figureMakerVersion(): string {
    return "";
}
