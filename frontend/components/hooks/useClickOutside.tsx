import { useEffect, useRef } from "react";

/**
 * Calls `handler` on a press outside the element `clickRef` is attached to.
 *
 * A press on a registered toggler is not outside. Togglers are the button
 * that opens the panel and anything the panel draws elsewhere in the page,
 * such as a dropdown in a portal. Several elements can share one id: a tool
 * button and the dropdowns of its panel all register under the tool's name.
 */
export function useOnClickOutside({ handler }) {
    const clickRef = useRef(null);
    const togglerRefs = useRef<Record<string, HTMLElement[]>>({});

    function addTogglerRef(id, el) {
        // A ref callback passes null without saying which element left, so
        // drop the ones that are no longer in the page.
        const kept = (togglerRefs.current[id] || []).filter(
            (other) => other !== el && other.isConnected
        );

        if (el) kept.push(el);

        if (kept.length) {
            togglerRefs.current[id] = kept;
        } else {
            delete togglerRefs.current[id];
        }
    }

    useEffect(() => {
        const listener = (event) => {
            if (
                Object.values(togglerRefs.current).some((els) =>
                    els.some((el) => el?.contains(event.target))
                )
            ) {
                return;
            }

            if (!clickRef.current || clickRef.current.contains(event.target)) {
                return;
            }

            handler(event);
        };

        document.addEventListener("mousedown", listener);

        document.addEventListener("touchstart", listener);

        return () => {
            document.removeEventListener("mousedown", listener);

            document.removeEventListener("touchstart", listener);
        };
    }, [clickRef, handler]);

    return {
        clickRef,
        togglerRefs,
        addTogglerRef,
    };
}
