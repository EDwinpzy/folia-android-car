import type { LyricData } from '../../types';
import { isInterludeLine } from './parserCore';

// Pure serializer turning lyric timelines into compact [startMs, text] tuples for Android home widgets.

export type WidgetLyricLine = [number, string];

const MAX_WIDGET_LYRIC_LINES = 300;
const MAX_WIDGET_LYRIC_TEXT = 120;
const lineCache = new WeakMap<LyricData, WidgetLyricLine[]>();

/** Serializes a lyric timeline into monotonic [startMs, text] pairs for the native home widget. */
export const buildWidgetLyricLines = (lyrics: LyricData | null | undefined): WidgetLyricLine[] => {
    if (!lyrics || lyrics.lines.length === 0) return [];
    const cached = lineCache.get(lyrics);
    if (cached) return cached;
    const result: WidgetLyricLine[] = [];
    let lastStartMs = 0;
    for (const line of lyrics.lines) {
        if (result.length >= MAX_WIDGET_LYRIC_LINES) break;
        if (isInterludeLine(line)) continue;
        const text = line.fullText.replace(/[\r\n]+/g, ' ').trim();
        if (!text) continue;
        const rawMs = Math.round(line.startTime * 1000);
        const startMs = Number.isFinite(rawMs) ? Math.max(0, rawMs) : lastStartMs;
        const monotonicMs = Math.max(lastStartMs, startMs);
        result.push([monotonicMs, text.slice(0, MAX_WIDGET_LYRIC_TEXT)]);
        lastStartMs = monotonicMs;
    }
    lineCache.set(lyrics, result);
    return result;
};
