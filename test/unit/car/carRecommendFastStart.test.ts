import { describe, expect, it, vi } from 'vitest';
import type { SongResult } from '@/types';
import type { PersonalFmLaunch } from '@/types/personalFm';

const mocks = vi.hoisted(() => ({
    getPersonalFm: vi.fn(),
}));

vi.mock('@/services/onlineMusic/omni', () => ({
    omni: {
        getPersonalFm: mocks.getPersonalFm,
    },
}));

import { loadTvPersonalFmBatch } from '@/tv/services/tvPersonalFm';

const makeSong = (id: string): SongResult => ({
    id,
    name: `Song ${id}`,
    artists: [{ id: 1, name: 'Artist' }],
    album: { id: 1, name: 'Album' },
    durationMs: 180_000,
    sourceRef: { kind: 'online', providerId: 'qq', mediaId: id },
} as unknown as SongResult);

describe('loadTvPersonalFmBatch firstBatchOnly', () => {
    it('returns after the first non-empty batch instead of looping for 20 tracks', async () => {
        mocks.getPersonalFm.mockReset()
            .mockResolvedValueOnce([makeSong('1'), makeSong('2'), makeSong('3')])
            .mockResolvedValueOnce([makeSong('4'), makeSong('5'), makeSong('6')]);
        const launch: PersonalFmLaunch = { mode: 'DEFAULT', scene: null, station: 'guess-you-like' };

        const songs = await loadTvPersonalFmBatch(launch, [], () => true, { firstBatchOnly: true });
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(1);
        expect(songs.map(song => song.id)).toEqual(['1', '2', '3']);
    });

    it('still refills up to 20 tracks across multiple requests when firstBatchOnly is false', async () => {
        mocks.getPersonalFm.mockReset()
            .mockResolvedValueOnce([makeSong('1'), makeSong('2'), makeSong('3')])
            .mockResolvedValueOnce([makeSong('4'), makeSong('5'), makeSong('6')])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([]);
        const launch: PersonalFmLaunch = { mode: 'DEFAULT', scene: null, station: 'guess-you-like' };

        const songs = await loadTvPersonalFmBatch(launch, [], () => true);
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(4);
        expect(songs.map(song => song.id)).toEqual(['1', '2', '3', '4', '5', '6']);
    });
});
