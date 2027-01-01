import { useCallback, useLayoutEffect, useRef } from 'react';
import { useMotionValue, useMotionValueEvent, type MotionValue } from 'framer-motion';
import { createExternalClock } from '../services/onlineMusic/externalClock';
import { MAX_EXTRAPOLATION_SEC } from '../services/hifi/hifiClock';

// Only native playback needs interpolation; Web Audio already supplies its actual position at 30 fps.
export const useCarLyricClock = (source: MotionValue<number>, {
    playing, enabled, native, reducedMotion, fps, trackKey,
}: {
    playing: boolean;
    enabled: boolean;
    native: boolean;
    reducedMotion: boolean;
    fps: number;
    trackKey: string;
}): MotionValue<number> => {
    const displayTime = useMotionValue(source.get());
    const clockRef = useRef<ReturnType<typeof createExternalClock> | null>(null);
    const sampleRef = useRef({ position: source.get(), at: performance.now() });
    const modeRef = useRef({ playing, native, trackKey, source });
    const frameRef = useRef(0);
    const lastPaintRef = useRef(0);
    if (!clockRef.current) {
        clockRef.current = createExternalClock();
        clockRef.current.sync({ positionSec: source.get(), paused: !playing || !native || reducedMotion });
    }
    const clock = clockRef.current;
    const interval = 1000 / Math.max(1, reducedMotion ? Math.min(fps, 5) : fps);

    const publish = useCallback((position: number, now: number, force = false) => {
        if (!force && now - lastPaintRef.current < interval) return;
        lastPaintRef.current = now;
        displayTime.set(position);
    }, [displayTime, interval]);

    const cancelFrame = useCallback(() => {
        if (frameRef.current) cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
    }, []);

    const requestTick = useCallback(() => {
        if (!enabled || !playing || !native || reducedMotion || frameRef.current) return;
        const tick = (now: number) => {
            frameRef.current = 0;
            const expired = now - sampleRef.current.at >= MAX_EXTRAPOLATION_SEC * 1000;
            publish(clock.read(now), now, expired);
            if (!expired) frameRef.current = requestAnimationFrame(tick);
        };
        frameRef.current = requestAnimationFrame(tick);
    }, [clock, enabled, native, playing, publish, reducedMotion]);

    const syncSample = useCallback((position: number) => {
        if (!enabled || !Number.isFinite(position)) return;
        const now = performance.now();
        const previous = sampleRef.current;
        const elapsed = Math.max(0, (now - previous.at) / 1000);
        const discontinuity = position < previous.position - 0.025 || position - previous.position > elapsed + 0.35;
        const interpolate = playing && native && !reducedMotion;
        clock.sync({ positionSec: position, paused: !interpolate, nowMs: now, holdBackward: interpolate && !discontinuity });
        sampleRef.current = { position, at: now };
        if (!interpolate || discontinuity) publish(interpolate ? clock.read(now) : position, now, !playing || discontinuity);
        requestTick();
    }, [clock, enabled, native, playing, publish, reducedMotion, requestTick]);

    useMotionValueEvent(source, 'change', syncSample);
    useLayoutEffect(() => {
        const previous = modeRef.current;
        const position = source.get();
        const now = performance.now();
        const pausingNative = previous.playing && !playing && previous.native && native
            && previous.trackKey === trackKey && previous.source === source;
        const resumingNative = !previous.playing && playing && previous.native && native
            && previous.trackKey === trackKey && previous.source === source && position === sampleRef.current.position;
        // The last native sample may predate a pause or resume; retain the displayed position until the next sample.
        const shown = pausingNative || resumingNative ? clock.read(now) : position;
        modeRef.current = { playing, native, trackKey, source };
        if (!enabled) return;
        clock.sync({ positionSec: shown, paused: !playing || !native || reducedMotion, nowMs: now });
        sampleRef.current = { position, at: now };
        publish(shown, now, true);
        requestTick();
        return cancelFrame;
    }, [cancelFrame, clock, enabled, native, playing, publish, reducedMotion, requestTick, source, trackKey]);

    return displayTime;
};
