import { useLayoutEffect, useRef, useState, type FocusEvent, type RefObject } from 'react';

// Keeps the car queue window and its keyboard neighbors mounted around the scroll viewport.
const VIRTUALIZE_AFTER = 40;
const OVERSCAN = 4;
const INITIAL_RANGE = { start: 0, end: 8 };

export const useCarQueueWindow = (
    listRef: RefObject<HTMLDivElement | null>,
    count: number,
    currentIndex: number,
) => {
    const enabled = count > VIRTUALIZE_AFTER;
    const trackRef = useRef<HTMLDivElement>(null);
    const rangeRef = useRef(INITIAL_RANGE);
    const [range, setRange] = useState(INITIAL_RANGE);
    const [focusedIndex, setFocusedIndex] = useState(-1);

    useLayoutEffect(() => {
        const list = listRef.current;
        const track = trackRef.current;
        if (!enabled || !list || !track) return;

        let rowStep = 0;
        let viewportHeight = 0;
        let paddingTop = 0;
        let scrollTop = 0;

        const updateRange = () => {
            if (rowStep <= 0 || viewportHeight <= 0) return;
            scrollTop = list.scrollTop;
            const offset = scrollTop - paddingTop;
            const start = Math.max(0, Math.floor(offset / rowStep) - OVERSCAN);
            const end = Math.min(count, Math.ceil((offset + viewportHeight) / rowStep) + OVERSCAN);
            if (rangeRef.current.start === start && rangeRef.current.end === end) return;
            const next = { start, end };
            rangeRef.current = next;
            setRange(next);
        };

        // CSS owns the responsive row size; preserve the scroll anchor when its stride changes.
        const measure = () => {
            const nextStep = track.getBoundingClientRect().height / count;
            const nextPadding = Number.parseFloat(getComputedStyle(list).paddingTop) || 0;
            viewportHeight = list.clientHeight;
            if (rowStep > 0 && nextStep > 0 && rowStep !== nextStep && scrollTop > paddingTop) {
                list.scrollTop = nextPadding + (scrollTop - paddingTop) * nextStep / rowStep;
            }
            rowStep = nextStep;
            paddingTop = nextPadding;
            updateRange();
        };

        measure();
        list.addEventListener('scroll', updateRange, { passive: true });
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        if (observer) {
            observer.observe(list);
            observer.observe(track);
        } else {
            window.addEventListener('resize', measure);
        }
        return () => {
            list.removeEventListener('scroll', updateRange);
            observer?.disconnect();
            window.removeEventListener('resize', measure);
        };
    }, [count, enabled, listRef]);

    const onFocus = (event: FocusEvent<HTMLDivElement>) => {
        if (!(event.target instanceof HTMLButtonElement)) return;
        const index = event.target.dataset.carQueueIndex;
        if (index !== undefined) setFocusedIndex(Number(index));
    };
    const onBlur = (event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocusedIndex(-1);
    };

    const indices = enabled ? new Set<number>() : null;
    if (indices) {
        const add = (index: number) => {
            if (index >= 0 && index < count) indices.add(index);
        };
        for (let index = range.start; index < range.end && index < count; index += 1) add(index);
        // Keep Tab entry points, the current-track target, and immediate D-pad neighbors available.
        add(0);
        add(count - 1);
        add(currentIndex);
        if (focusedIndex >= 0 && focusedIndex < count) {
            add(focusedIndex - 1);
            add(focusedIndex);
            add(focusedIndex + 1);
        }
    }
    return { trackRef, indices: indices && [...indices].sort((a, b) => a - b), onFocus, onBlur };
};
