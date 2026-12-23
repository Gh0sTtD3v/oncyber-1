/**
 * The grid sizes a visitor can choose between on the pages that list their
 * own things (My destinations, My games): a fuller grid and one card at a
 * time. The fuller grid follows the screen, so a card is never too small
 * to read (Rayan, 2026-12-09):
 *
 * - a phone held upright is narrow and tall: one column of two cards, each
 *   as wide as the screen;
 * - a phone on its side is wide and short: one row of two cards;
 * - anything larger: two by two.
 */
export interface GridSize {
    columns: number;
    rows: number;
}

export type GridScreen = "phone" | "short" | "wide";

/** A screen this short has room for one row of cards. */
export const SHORT_GRID_MAX_HEIGHT = 520;
export const SHORT_GRID_QUERY = `(max-height: ${SHORT_GRID_MAX_HEIGHT}px)`;

const ONE: GridSize = { columns: 1, rows: 1 };
const SIZES: Record<GridScreen, GridSize[]> = {
    phone: [{ columns: 1, rows: 2 }, ONE],
    short: [{ columns: 2, rows: 1 }, ONE],
    wide: [{ columns: 2, rows: 2 }, ONE],
};

/** Narrow wins: a small phone upright is also short. */
export const gridScreen = (narrow: boolean, short: boolean): GridScreen =>
    narrow ? "phone" : short ? "short" : "wide";

export const gridSizes = (screen: GridScreen) => SIZES[screen];

/** "2×2": columns, then rows. */
export const gridSizeLabel = ({ columns, rows }: GridSize) =>
    `${columns}×${rows}`;

/** What a screen reader says for the choice. */
export const gridSizeName = ({ columns, rows }: GridSize) =>
    rows === 1 && columns === 1
        ? "One at a time"
        : `${columns} by ${rows} grid`;

/**
 * The size on show: the choice (0 the fuller grid, 1 one at a time) among
 * the sizes this screen offers. The choice is kept when the screen turns
 * or the window is resized.
 */
export const gridSizeAt = (screen: GridScreen, choice: number): GridSize => {
    const sizes = gridSizes(screen);
    return sizes[Math.min(Math.max(0, choice | 0), sizes.length - 1)];
};
