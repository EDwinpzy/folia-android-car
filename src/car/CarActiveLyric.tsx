import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useMotionValueEvent, type MotionValue } from 'framer-motion';
import type { Line } from '../types';
import { buildLineGraphemeTimeline } from '../utils/lyrics/graphemeTiming';

// The active car lyric follows the same word and syllable timings as the shared lyric renderers.
export const CarActiveLyric = ({
    line,
    nextStartTime,
    currentTime,
}: {
    line: Line;
    nextStartTime?: number;
    currentTime: MotionValue<number>;
}) => {
    const rootRef = useRef<HTMLSpanElement>(null);
    const glyphsRef = useRef<(HTMLSpanElement | undefined)[]>([]);
    const fillsRef = useRef<Uint8Array>(new Uint8Array());
    const timeline = useMemo(() => {
        const endTime = line.endTime > line.startTime ? line.endTime
            : nextStartTime !== undefined && nextStartTime > line.startTime ? nextStartTime : line.startTime + 4;
        return buildLineGraphemeTimeline({ ...line, endTime });
    }, [line, nextStartTime]);

    const paint = useCallback((time: number) => {
        const glyphs = glyphsRef.current;
        const fills = fillsRef.current;
        for (let index = 0; index < timeline.length; index += 1) {
            const timing = timeline[index];
            const glyph = glyphs[index];
            if (!glyph) continue;
            const progress = time < timing.startTime ? 0 : timing.endTime <= timing.startTime ? 1
                : Math.min(1, Math.max(0, (time - timing.startTime) / (timing.endTime - timing.startTime)));
            const fill = Math.round(progress * 100);
            const previousFill = fills[index];
            if (previousFill === fill) continue;
            fills[index] = fill;
            if (previousFill === 255 || previousFill === 0 || previousFill === 100 || fill === 0 || fill === 100) {
                glyph.dataset.fill = fill === 0 ? 'waiting' : fill === 100 ? 'sung' : 'active';
            }
            if (fill > 0 && fill < 100) glyph.style.setProperty('--car-glyph-fill', `${fill}%`);
            else glyph.style.removeProperty('--car-glyph-fill');
        }
    }, [timeline]);

    useLayoutEffect(() => {
        glyphsRef.current = Array.from(rootRef.current?.querySelectorAll<HTMLSpanElement>('.car-lyric-glyph') ?? []);
        fillsRef.current = new Uint8Array(timeline.length).fill(255);
        paint(currentTime.get());
    }, [currentTime, paint, timeline]);
    useMotionValueEvent(currentTime, 'change', paint);

    return (
        <span ref={rootRef} className="car-theme-current" dir="auto" aria-hidden="true">
            {timeline.map((timing, index) => (
                <span key={index} className="car-lyric-glyph" data-fill="waiting">{timing.char}</span>
            ))}
        </span>
    );
};
