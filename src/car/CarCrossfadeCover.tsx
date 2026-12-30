import { useEffect, useRef, useState, type RefObject } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { CarPlayerPreset } from '../types/carPlayerLook';
import {
    pushCarCoverLayer,
    settleCarCoverLayers,
    type CarCoverLayer,
} from './carCoverCrossfade';

// Crossfading cover image and dock text motion helpers; outgoing cover layers stay mounted until covered.

export const CarCrossfadeImage = ({
    src,
    fallbackSrc = null,
    className,
    imgClassName,
    fadeMs = 520,
}: {
    src: string | null;
    fallbackSrc?: string | null;
    className?: string;
    imgClassName?: string;
    fadeMs?: number;
}) => {
    const reducedMotion = useReducedMotion();
    const [layers, setLayers] = useState<CarCoverLayer[]>([]);
    const [fadingOut, setFadingOut] = useState(false);
    const keyRef = useRef(0);
    const instantRef = useRef(true);

    useEffect(() => {
        let cancelled = false;
        let fadeOutTimer: number | undefined;

        const beginFadeOut = () => {
            setFadingOut(true);
            fadeOutTimer = window.setTimeout(() => {
                if (!cancelled) setLayers([]);
            }, fadeMs + 80);
        };

        const commit = (resolvedSrc: string) => {
            if (cancelled) return;
            keyRef.current += 1;
            const instant = instantRef.current || Boolean(reducedMotion);
            instantRef.current = false;
            const key = `car-cover-${keyRef.current}`;
            setFadingOut(false);
            setLayers(current => pushCarCoverLayer(current, resolvedSrc, key, instant));
        };

        const loadDecoded = (url: string): Promise<void> => new Promise((resolve, reject) => {
            const loader = new Image();
            loader.decoding = 'async';
            loader.onload = () => resolve();
            loader.onerror = () => reject(new Error('cover load failed'));
            loader.src = url;
            if (typeof loader.decode === 'function') {
                void loader.decode().then(resolve, reject);
            }
        });

        const candidates = [src, fallbackSrc].filter((value, index, list): value is string => (
            Boolean(value) && list.indexOf(value) === index
        ));
        const tryCandidate = (index: number): void => {
            if (cancelled) return;
            if (index >= candidates.length) {
                beginFadeOut();
                return;
            }
            void loadDecoded(candidates[index]).then(() => commit(candidates[index]), () => tryCandidate(index + 1));
        };

        if (candidates.length === 0) {
            beginFadeOut();
        } else {
            tryCandidate(0);
        }

        return () => {
            cancelled = true;
            if (fadeOutTimer !== undefined) window.clearTimeout(fadeOutTimer);
        };
    }, [src, fallbackSrc, fadeMs, reducedMotion]);

    const top = layers[layers.length - 1];
    const settlingKey = !fadingOut && layers.length > 1 && top ? top.key : null;
    useEffect(() => {
        if (!settlingKey) return undefined;
        const timer = window.setTimeout(() => {
            setLayers(current => settleCarCoverLayers(current, settlingKey));
        }, fadeMs + 80);
        return () => window.clearTimeout(timer);
    }, [fadeMs, settlingKey]);

    return (
        <div className={className} aria-hidden="true">
            {layers.map((layer, index) => (
                <motion.div
                    key={layer.key}
                    className="car-crossfade-image-layer"
                    style={{ zIndex: index }}
                    initial={{ opacity: layer.initialOpacity }}
                    animate={{ opacity: fadingOut ? 0 : 1 }}
                    transition={{
                        duration: fadingOut || layer.initialOpacity === 0 ? fadeMs / 1000 : 0,
                        ease: [0.22, 1, 0.36, 1],
                    }}
                >
                    <img className={imgClassName} src={layer.src} alt="" decoding="async" draggable={false} />
                </motion.div>
            ))}
        </div>
    );
};

export const useCarDockSoftTransitions = (
    pageRef: RefObject<HTMLDivElement | null>,
    dock: CarPlayerPreset,
    songKey: string,
) => {
    const reducedMotion = useReducedMotion();
    const previousRef = useRef<{ dock: CarPlayerPreset; songKey: string } | null>(null);

    useEffect(() => {
        const previous = previousRef.current;
        previousRef.current = { dock, songKey };
        if (!previous || reducedMotion || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
            return undefined;
        }
        const page = pageRef.current;
        if (!page) return undefined;

        const animations: Animation[] = [];
        const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
        if (previous.songKey !== songKey && previous.dock === dock) {
            page.querySelectorAll<HTMLElement>('.tv-control-song strong, .tv-control-song small').forEach(node => {
                animations.push(node.animate(
                    [
                        { opacity: 0.2, transform: 'translate3d(0, 4px, 0)' },
                        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                    ],
                    { duration: 320, easing: ease },
                ));
            });
        }
        if (previous.dock !== dock) {
            const meta = page.querySelector<HTMLElement>('.tv-control-song');
            if (meta) {
                animations.push(meta.animate(
                    [
                        { opacity: 0, transform: 'translate3d(0, 8px, 0)' },
                        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                    ],
                    { duration: 360, easing: ease },
                ));
            }
        }

        return () => {
            for (const animation of animations) animation.cancel();
        };
    }, [dock, pageRef, reducedMotion, songKey]);
};
