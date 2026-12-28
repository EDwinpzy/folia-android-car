// src/car/carMotion.ts

import { useEffect, type RefObject } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(REDUCED_MOTION_QUERY).matches
        : false
);

export const useCarModalPresentation = (enabled: boolean, panelRef: RefObject<HTMLDivElement | null>) => {
    useEffect(() => {
        const panel = panelRef.current;
        if (!enabled || !panel || prefersReducedMotion()) return undefined;
        const animation = panel.animate(
            [
                { opacity: 0, transform: 'translate3d(0, 16px, 0) scale(0.965)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
        return () => animation.cancel();
    }, [enabled, panelRef]);
};
