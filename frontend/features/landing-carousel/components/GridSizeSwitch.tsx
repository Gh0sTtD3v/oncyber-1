import { useEffect, useState } from "react";
import { MOBILE_GRID_QUERY } from "../coverPreloads";
import {
    SHORT_GRID_QUERY,
    gridScreen,
    gridSizeAt,
    gridSizeLabel,
    gridSizeName,
    gridSizes,
    type GridSize,
} from "../grid/gridSize";

/** Whether the screen matches a media query, kept current. */
function useMediaQuery(media: string) {
    const [matches, setMatches] = useState(false);
    useEffect(() => {
        const query = window.matchMedia?.(media);
        if (!query) return;
        const update = () => setMatches(query.matches);
        update();
        query.addEventListener?.("change", update);
        return () => query.removeEventListener?.("change", update);
    }, [media]);
    return matches;
}

/**
 * The grid size of a page that lists the visitor's own things, and the
 * switch that changes it (inside `ViewControls`, GridPage.tsx). The sizes
 * on offer follow the screen (grid/gridSize.ts): the phone width is the
 * landing grid's own.
 */
export function useGridSize(): { size: GridSize; control: JSX.Element } {
    const screen = gridScreen(
        useMediaQuery(MOBILE_GRID_QUERY),
        useMediaQuery(SHORT_GRID_QUERY)
    );
    const [choice, setChoice] = useState(0);
    const size = gridSizeAt(screen, choice);
    const control = (
        <div className="density" role="group" aria-label="Grid size">
            {gridSizes(screen).map((option, index) => (
                <button
                    key={gridSizeLabel(option)}
                    aria-label={gridSizeName(option)}
                    aria-pressed={index === choice}
                    onClick={() => setChoice(index)}
                >
                    {gridSizeLabel(option)}
                </button>
            ))}
        </div>
    );
    return { size, control };
}
