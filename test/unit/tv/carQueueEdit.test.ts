import { describe, expect, it } from 'vitest';
import {
    editUpcomingCarQueue,
    filterCarQueueIndices,
    formatCarQueueDuration,
} from '../../../src/car/carQueueEdit';
import type { SongResult } from '../../../src/types';

// Tests edits by queue index, including when a song occurs more than once.
const makeSong = (name: string, durationMs = 0, artist = '', album = '') => ({
    id: 1,
    name,
    durationMs,
    artists: artist ? [{ id: 1, name: artist }] : [],
    album: album ? { id: 1, name: album } : undefined,
}) as unknown as SongResult;
const previous = makeSong('previous');
const active = makeSong('active');
const first = makeSong('first');
const second = makeSong('second');
const third = makeSong('third');
const queue = [previous, active, first, second, third];

describe('editing the car queue', () => {
    it('moves a selected entry ahead without changing the playing slot', () => {
        expect(editUpcomingCarQueue(queue, 1, { type: 'next', index: 4 }))
            .toEqual([previous, active, third, first, second]);
        expect(editUpcomingCarQueue(queue, 1, { type: 'down', index: 2 }))
            .toEqual([previous, active, second, first, third]);
    });

    it('preserves the active song when removing or clearing entries', () => {
        expect(editUpcomingCarQueue(queue, 1, { type: 'remove', index: 1 })).toBe(queue);
        expect(editUpcomingCarQueue(queue, 1, { type: 'up', index: 2 })).toBe(queue);
        expect(editUpcomingCarQueue(queue, 1, { type: 'remove', index: 3 }))
            .toEqual([previous, active, first, third]);
        expect(editUpcomingCarQueue(queue, 1, { type: 'clear' })).toEqual([previous, active]);
    });

    it('reorders upcoming entries via drag move without touching played or active prefix', () => {
        expect(editUpcomingCarQueue(queue, 1, { type: 'move', from: 4, to: 2 }))
            .toEqual([previous, active, third, first, second]);
        expect(editUpcomingCarQueue(queue, 1, { type: 'move', from: 2, to: 4 }))
            .toEqual([previous, active, second, third, first]);
        expect(editUpcomingCarQueue(queue, 1, { type: 'move', from: 1, to: 3 })).toBe(queue);
        expect(editUpcomingCarQueue(queue, 1, { type: 'move', from: 3, to: 1 })).toBe(queue);
        expect(editUpcomingCarQueue(queue, 1, { type: 'move', from: 3, to: 3 })).toBe(queue);
    });

    it('formats total queue duration across minutes and hours', () => {
        expect(formatCarQueueDuration([makeSong('a', 0), makeSong('b', Number.NaN)])).toBe('');
        expect(formatCarQueueDuration([makeSong('a', 185_000), makeSong('b', 200_000)])).toBe('6:25');
        expect(formatCarQueueDuration([makeSong('a', 3_600_000), makeSong('b', 65_000)])).toBe('1:01:05');
    });

    it('filters queue by title, artist, or album while preserving original indices', () => {
        const catalog = [
            makeSong('Midnight Drive', 210_000, 'Neon Pulse', 'Highway'),
            makeSong('Morning Coffee', 180_000, 'Sunbeam', 'Acoustic'),
            makeSong('Night Rain', 240_000, 'Neon Pulse', 'City Lights'),
        ];
        expect(filterCarQueueIndices(catalog, '', song => song.artists?.[0]?.name ?? '')).toEqual([0, 1, 2]);
        expect(filterCarQueueIndices(catalog, 'neon', song => song.artists?.[0]?.name ?? '')).toEqual([0, 2]);
        expect(filterCarQueueIndices(catalog, 'ACOUSTIC', song => song.artists?.[0]?.name ?? '')).toEqual([1]);
        expect(filterCarQueueIndices(catalog, 'missing', song => song.artists?.[0]?.name ?? '')).toEqual([]);
    });
});
