import { describe, expect, it } from 'vitest';
import type { LyricData, Line } from '../../../src/types';
import { buildWidgetLyricLines } from '../../../src/utils/lyrics/widgetLyricLines';

// test/unit/lyrics/widgetLyricLines.test.ts

const line = (startTime: number, fullText: string): Line => ({
    startTime,
    endTime: startTime + 2,
    fullText,
    words: [],
});

describe('buildWidgetLyricLines', () => {
    it('returns an empty list without lyrics and caches by lyrics identity', () => {
        expect(buildWidgetLyricLines(null)).toEqual([]);
        expect(buildWidgetLyricLines(undefined)).toEqual([]);
        expect(buildWidgetLyricLines({ lines: [] })).toEqual([]);
        const lyrics: LyricData = { lines: [line(1, '第一句')] };
        const first = buildWidgetLyricLines(lyrics);
        expect(first).toEqual([[1000, '第一句']]);
        expect(buildWidgetLyricLines(lyrics)).toBe(first);
    });

    it('drops blank lines, flattens newlines and keeps start times monotonic', () => {
        const lyrics: LyricData = {
            lines: [
                line(2.5, '  后来\n才算明白  '),
                line(1.2, '越早的歌词'),
                line(5, '   '),
                line(8, '下一句'),
            ],
        };
        expect(buildWidgetLyricLines(lyrics)).toEqual([
            [2500, '后来 才算明白'],
            [2500, '越早的歌词'],
            [8000, '下一句'],
        ]);
    });

    it('skips interlude placeholder lines so the widget keeps the surrounding lyric', () => {
        const lyrics: LyricData = {
            lines: [
                line(1, '主歌第一句'),
                line(8, '......'),
                line(20, '副歌第一句'),
            ],
        };
        expect(buildWidgetLyricLines(lyrics)).toEqual([
            [1000, '主歌第一句'],
            [20000, '副歌第一句'],
        ]);
    });

    it('caps line count and text length for widget storage', () => {
        const lyrics: LyricData = {
            lines: Array.from({ length: 400 }, (_, index) => line(index, `第${index}句` + '长'.repeat(150))),
        };
        const result = buildWidgetLyricLines(lyrics);
        expect(result).toHaveLength(300);
        expect(result[0][1]).toHaveLength(120);
    });
});
