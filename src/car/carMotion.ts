// src/car/carMotion.ts

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const ORIGIN_TTL_MS = 1000;
const SMOOTH_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const RIPPLE_DURATION = 820;

let pendingOrigin: { rect: DOMRect; capturedAt: number } | null = null;

const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(REDUCED_MOTION_QUERY).matches
        : false
);

export const captureCarPlayerOrigin = (element: HTMLElement | null) => {
    if (!element || typeof element.getBoundingClientRect !== 'function') return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pendingOrigin = { rect, capturedAt: performance.now() };
};

const consumeCarPlayerOrigin = (): DOMRect | null => {
    const snapshot = pendingOrigin;
    pendingOrigin = null;
    if (!snapshot || performance.now() - snapshot.capturedAt > ORIGIN_TTL_MS) return null;
    return snapshot.rect;
};

export const useCarModalPresentation = (enabled: boolean, panelRef: RefObject<HTMLDivElement | null>) => {
    useEffect(() => {
        const panel = panelRef.current;
        if (!enabled || !panel || typeof panel.animate !== 'function' || prefersReducedMotion()) return undefined;
        const animation = panel.animate(
            [
                { opacity: 0, transform: 'translate3d(0, 16px, 0) scale(0.965)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 240, easing: SMOOTH_EASE },
        );
        return () => animation.cancel();
    }, [enabled, panelRef]);
};

const animateCarPlayerRipple = (page: HTMLDivElement, origin: DOMRect) => {
    const app = page.closest<HTMLElement>('.tv-app.is-car');
    const home = app?.querySelector<HTMLElement>('.car-cockpit[hidden]');
    if (!app || !home || !CSS.supports('clip-path', 'circle(10px at 0 0)')) return undefined;

    const bounds = page.getBoundingClientRect();
    const x = Math.max(0, Math.min(bounds.width, origin.left + origin.width / 2 - bounds.left));
    const y = Math.max(0, Math.min(bounds.height, origin.top + origin.height / 2 - bounds.top));
    const radius = Math.ceil(Math.hypot(Math.max(x, bounds.width - x), Math.max(y, bounds.height - y))) + 6;
    const wave = document.createElement('div');
    wave.className = 'car-player-ripple';
    wave.setAttribute('aria-hidden', 'true');
    wave.style.setProperty('--ripple-x', `${x}px`);
    wave.style.setProperty('--ripple-y', `${y}px`);
    wave.style.setProperty('--ripple-size', `${radius * 2}px`);
    app.append(wave);
    app.dataset.carRipple = '';

    const timings = { duration: RIPPLE_DURATION, easing: 'cubic-bezier(0.46, 0.12, 0.35, 1)' };
    const reveal = page.animate([
        { clipPath: `circle(0px at ${x}px ${y}px)` },
        { clipPath: `circle(${radius}px at ${x}px ${y}px)` },
    ], timings);
    const backdrop = home.animate([
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'scale(0.96)', opacity: 0.58 },
    ], { ...timings, fill: 'both' });
    const rings = wave.animate([
        { transform: 'translate(-50%, -50%) scale(0.01)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(0.15)', opacity: 0.92, offset: 0.15 },
        { transform: 'translate(-50%, -50%) scale(0.84)', opacity: 0.65, offset: 0.84 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 },
    ], timings);

    const cleanup = () => {
        reveal.onfinish = null;
        delete app.dataset.carRipple;
        backdrop.cancel();
        rings.cancel();
        reveal.cancel();
        wave.remove();
    };
    reveal.onfinish = cleanup;
    return cleanup;
};

export const useCarPlayerEntrance = (
    pageRef: RefObject<HTMLDivElement | null>,
    artRef: RefObject<HTMLDivElement | null>,
    copyRef: RefObject<HTMLDivElement | null>,
) => {
    const originRef = useRef<DOMRect | null>(null);
    useLayoutEffect(() => {
        const originRect = originRef.current ??= consumeCarPlayerOrigin();
        const page = pageRef.current;
        if (!page || typeof page.animate !== 'function' || prefersReducedMotion()) return undefined;

        const animations: Animation[] = [];
        const cleanupRipple = originRect ? animateCarPlayerRipple(page, originRect) : undefined;
        if (!cleanupRipple) animations.push(page.animate(
            [
                { opacity: 0 },
                { opacity: 1 },
            ],
            { duration: 280, easing: SMOOTH_EASE },
        ));

        const art = artRef.current;
        if (art && typeof art.animate === 'function') {
            const targetRect = art.getBoundingClientRect();
            if (originRect && targetRect.width > 0 && targetRect.height > 0) {
                const deltaX = (originRect.left + originRect.width * 0.5) - (targetRect.left + targetRect.width * 0.5);
                const deltaY = (originRect.top + originRect.height * 0.5) - (targetRect.top + targetRect.height * 0.5);
                const scaleX = Math.max(0.35, Math.min(2, originRect.width / targetRect.width));
                const scaleY = Math.max(0.35, Math.min(2, originRect.height / targetRect.height));
                animations.push(art.animate(
                    [
                        {
                            transform: `translate3d(${deltaX.toFixed(1)}px, ${deltaY.toFixed(1)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`,
                            opacity: 0.85,
                        },
                        {
                            transform: 'translate3d(0, 0, 0) scale(1)',
                            opacity: 1,
                        },
                    ],
                    { duration: cleanupRipple ? 650 : 420, easing: SMOOTH_EASE },
                ));
            } else {
                animations.push(art.animate(
                    [
                        { transform: 'translate3d(0, 18px, 0) scale(0.92)', opacity: 0 },
                        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
                    ],
                    { duration: 360, easing: SMOOTH_EASE },
                ));
            }
        }

        const copy = copyRef.current;
        if (copy && typeof copy.animate === 'function') {
            animations.push(copy.animate(
                [
                    { transform: 'translate3d(0, 22px, 0)', opacity: 0 },
                    { transform: 'translate3d(0, 0, 0)', opacity: 1 },
                ],
                { duration: 380, delay: 45, fill: 'backwards', easing: SMOOTH_EASE },
            ));
        }

        const dock = page.querySelector<HTMLElement>('.tv-control-dock');
        if (dock && typeof dock.animate === 'function') {
            animations.push(dock.animate(
                [
                    { transform: 'translate3d(0, 26px, 0)', opacity: 0 },
                    { transform: 'translate3d(0, 0, 0)', opacity: 1 },
                ],
                { duration: 340, delay: 35, fill: 'backwards', easing: SMOOTH_EASE },
            ));
        }

        return () => {
            cleanupRipple?.();
            for (const animation of animations) animation.cancel();
        };
    }, [artRef, copyRef, pageRef]);
};
