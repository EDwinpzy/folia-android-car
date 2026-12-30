import { describe, expect, it } from 'vitest';
import {
    editUpcomingCarQueue,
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

});
