// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SongResult } from '@/types';
import type { PersonalFmLaunch } from '@/types/personalFm';

// test/unit/tv/tvPlaybackQueue.test.ts
// TV's queue keeps Personal FM going with a fresh batch instead of wrapping its first three tracks.

const mocks = vi.hoisted(() => ({
    getPersonalFm: vi.fn(),
    getFromCache: vi.fn(),
    saveToCache: vi.fn(),
    retireBlobUrl: vi.fn(),
    loadTvSongAudio: vi.fn(),
    loadTvSongLyrics: vi.fn(),
}));

vi.mock('@/services/db', () => ({
    getFromCache: mocks.getFromCache,
    saveToCache: mocks.saveToCache,
}));

vi.mock('@/services/playbackBlobUrls', () => ({
    retireBlobUrl: mocks.retireBlobUrl,
}));

vi.mock('@/services/onlineMusic/omni', () => ({
    omni: {
        getPersonalFm: mocks.getPersonalFm,
    },
}));

vi.mock('@/tv/services/tvPlaybackSource', () => ({
    loadTvSongAudio: mocks.loadTvSongAudio,
    loadTvSongLyrics: mocks.loadTvSongLyrics,
    TvPlaybackSourceError: class TvPlaybackSourceError extends Error {
        readonly reason: string;
        readonly failure?: unknown;
        constructor(reason: string, failure?: unknown) {
            super(reason);
            this.reason = reason;
            this.failure = failure;
        }
    },
}));

import {
    useTvPlaybackQueue,
    type TvPlaybackQueueModel,
} from '@/tv/hooks/useTvPlaybackQueue';
import type { TvAudioTransport } from '@/tv/hooks/useTvAudioTransport';
import { TvPlaybackSourceError } from '@/tv/services/tvPlaybackSource';
import { useAudioSettingsStore } from '@/stores/useAudioSettingsStore';
import { useCarPlaybackSettingsStore } from '@/stores/useCarPlaybackSettingsStore';
import * as carNativeAudio from '@/car/carNativeAudio';
import { useOnlineProviderAccountStore } from '@/stores/useOnlineProviderAccountStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const onlineSong = (mediaId: string): SongResult => ({
    id: mediaId,
    name: mediaId,
    artists: [],
    album: { id: '', name: '' },
    durationMs: 1000,
    sourceRef: { kind: 'online', providerId: 'netease', mediaId },
} as unknown as SongResult);

const launch: PersonalFmLaunch = { mode: 'DEFAULT', scene: null };

const createTransport = (): TvAudioTransport => ({
    audioRef: { current: null },
    currentTime: { get: () => 0 } as TvAudioTransport['currentTime'],
    positionRevision: 0,
    status: 'idle',
    duration: 0,
    hasSource: false,
    loadSource: vi.fn(),
    resume: vi.fn().mockResolvedValue(true),
    pause: vi.fn(),
    seekBy: vi.fn(),
    seekTo: vi.fn(),
    reset: vi.fn(),
    fail: vi.fn(),
});

let container: HTMLDivElement;
let root: Root;
let queue: TvPlaybackQueueModel;

const Harness = ({ transport, car }: { transport: TvAudioTransport; car: boolean }) => {
    queue = useTvPlaybackQueue(transport, car);
    return null;
};

const renderQueue = async (transport: TvAudioTransport, car = false) => {
    await act(async () => {
        root.render(createElement(Harness, { transport, car }));
        await Promise.resolve();
    });
};

const settleQueue = async () => {
    await Promise.resolve();
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useOnlineProviderAccountStore.setState({ activeProviderId: 'netease' });
    mocks.getPersonalFm.mockReset().mockResolvedValue([]);
    mocks.getFromCache.mockReset().mockResolvedValue(null);
    mocks.saveToCache.mockReset().mockResolvedValue(undefined);
    mocks.retireBlobUrl.mockReset();
    mocks.loadTvSongAudio.mockReset().mockImplementation((song: SongResult) => Promise.resolve({
        song,
        audioSrc: `blob:${song.id}`,
    }));
    mocks.loadTvSongLyrics.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

const seed = ['a', 'b', 'c', 'd', 'e'].map(onlineSong);
const batchOf = (start: number) => Array.from({ length: 5 }, (_, i) => onlineSong(String(start + i)));
const queueIds = () => queue.queue.map(song => song.id);

describe('TV Personal FM queue', () => {
    it('discards the car audio request when next is waiting for a new FM batch', async () => {
        const transport = createTransport();
        const load = vi.fn();
        transport.loadSource = load;
        transport.audioRef.current = document.createElement('audio');
        let resolveOld = () => {};
        mocks.loadTvSongAudio.mockReturnValueOnce(new Promise(resolve => {
            resolveOld = () => resolve({ song: seed[4], audioSrc: 'blob:old' });
        }));
        mocks.getPersonalFm.mockReturnValueOnce(new Promise(() => {}));
        await renderQueue(transport, true);
        await act(async () => {
            queue.playPersonalFm(seed, launch, 4);
            await settleQueue();
        });
        await act(async () => {
            queue.next();
            resolveOld();
            await settleQueue();
        });
        expect(load).not.toHaveBeenCalled();
    });

    it('adds 20 unique songs at two remaining and keeps the current track playing', async () => {
        const transport = createTransport();
        await renderQueue(transport);
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        await act(async () => {
            queue.playQueueItem(2);
            await settleQueue();
        });
        expect(mocks.getPersonalFm).not.toHaveBeenCalled();

        mocks.getPersonalFm
            .mockResolvedValueOnce(seed)
            .mockResolvedValueOnce(batchOf(0))
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(batchOf(5))
            .mockResolvedValueOnce(batchOf(10))
            .mockResolvedValueOnce(batchOf(15));
        await act(async () => {
            queue.next();
            await settleQueue();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledWith({ mode: 'DEFAULT', submode: null });
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(6);
        expect(queueIds()).toEqual([...seed.map(song => song.id), ...Array.from({ length: 20 }, (_, i) => String(i))]);
        expect(queue.currentSong?.id).toBe('d');
        expect(transport.loadSource).toHaveBeenCalledTimes(3);
    });

    it('joins the prefetch when next is pressed at the tail and advances once', async () => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        let finish!: (songs: SongResult[]) => void;
        mocks.getPersonalFm.mockReturnValueOnce(new Promise<SongResult[]>(resolve => { finish = resolve; }));

        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });
        await act(async () => {
            queue.next();
            queue.next();
            queue.next();
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('e');
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(1);

        await act(async () => {
            finish(batchOf(0));
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('0');
        expect(queue.queue).toHaveLength(10);
    });

    it.each(['pause', 'seek'] as const)('does not advance after %s cancels a pending tail skip', async action => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        let finish!: (songs: SongResult[]) => void;
        mocks.getPersonalFm.mockReturnValueOnce(new Promise<SongResult[]>(resolve => { finish = resolve; }));
        await act(async () => {
            queue.playQueueItem(4);
            await settleQueue();
        });
        await act(async () => {
            queue.next();
            if (action === 'pause') queue.pause();
            else queue.seekBy(-10);
            await settleQueue();
        });
        await act(async () => {
            finish(batchOf(0));
            await settleQueue();
        });
        expect(queue.queue).toHaveLength(10);
        expect(queue.currentSong?.id).toBe('e');
    });

    it('retries prefetch on the last track after a penultimate-track request failed', async () => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        let finish!: (songs: SongResult[]) => void;
        mocks.getPersonalFm
            .mockReturnValueOnce(new Promise<SongResult[]>(resolve => { finish = resolve; }))
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(batchOf(0));
        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });
        await act(async () => {
            queue.next();
            await settleQueue();
        });
        await act(async () => {
            finish([]);
            await settleQueue();
        });
        expect(queue.queue).toHaveLength(10);
        expect(queue.currentSong?.id).toBe('e');
    });

    it('stops after repeated duplicate responses and never wraps the FM queue', async () => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        mocks.getPersonalFm.mockResolvedValue(seed);
        await act(async () => {
            queue.playQueueItem(4);
            await settleQueue();
        });
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(2);
        expect(queue.error).toBeNull();

        await act(async () => {
            queue.next();
            await settleQueue();
        });
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(4);
        expect(queueIds()).toEqual(seed.map(song => song.id));
        expect(queue.currentSong?.id).toBe('e');
        expect(queue.error).toBe('personal-fm-empty');
    });

    it('keeps FM mode when playback restarts from the current track', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });
        await act(async () => {
            queue.resumeCurrent();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('b');

        mocks.getPersonalFm.mockResolvedValueOnce([onlineSong('f')]);
        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(3);
        expect(queueIds()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
        expect(queue.currentSong?.id).toBe('d');
    });

    it('keeps FM mode when selecting an item from the current FM queue', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.playQueueItem(0);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('b');

        mocks.getPersonalFm.mockResolvedValueOnce([onlineSong('f')]);
        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(3);
        expect(queueIds()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
        expect(queue.currentSong?.id).toBe('d');
    });

    it('ends FM when the active provider changes', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('b');

        await act(async () => {
            useOnlineProviderAccountStore.getState().setActiveProviderId('qishui');
            await Promise.resolve();
        });
        await act(async () => {
            queue.playQueueItem(4);
            queue.next();
            await settleQueue();
        });

        expect(mocks.getPersonalFm).not.toHaveBeenCalled();
        expect(queue.currentSong?.id).toBe('a');
    });

    it('keeps sourceFailure undefined for local file source errors', async () => {
        const { TvPlaybackSourceError } = await import('@/tv/services/tvPlaybackSource');
        const localSong = {
            id: 'local_1',
            name: 'Local Track',
            artists: [],
            album: { id: '', name: '' },
            durationMs: 1000,
            source: 'local',
            localSongId: 'local_1',
        } as unknown as SongResult;
        mocks.loadTvSongAudio.mockRejectedValueOnce(new TvPlaybackSourceError('local-file-unavailable'));

        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playQueue([localSong], 0);
            await settleQueue();
        });

        expect(queue.error).toBe('local-file-unavailable');
        expect(queue.sourceFailure).toBeUndefined();
    });

    it('passes only owned blobUrl to retireBlobUrl instead of cached proxy audioSrc', async () => {
        const first = onlineSong('proxy-1');
        const second = onlineSong('cached-2');
        mocks.loadTvSongAudio
            .mockResolvedValueOnce({
                audioSrc: 'blob:https://localhost/proxied-audio',
                blobUrl: null,
                song: first,
                localSong: null,
            })
            .mockResolvedValueOnce({
                audioSrc: 'blob:https://localhost/owned-cache-blob',
                blobUrl: 'blob:https://localhost/owned-cache-blob',
                song: second,
                localSong: null,
            });

        const transport = createTransport();
        await renderQueue(transport, true);

        await act(async () => {
            queue.playQueue([first, second], 0);
            await settleQueue();
        });
        expect(mocks.retireBlobUrl).toHaveBeenLastCalledWith(null);

        await act(async () => {
            queue.next();
            await settleQueue();
        });
        expect(mocks.retireBlobUrl).toHaveBeenLastCalledWith('blob:https://localhost/owned-cache-blob');
    });
});

it('car refuses a stale native queue request before React renders the reordered queue', async () => {
    const transport: TvAudioTransport = { ...createTransport(), status: 'paused' };
    await renderQueue(transport, true);
    await act(async () => {
        queue.playQueue(seed, 0);
        await settleQueue();
    });
    await act(async () => {
        queue.editCarQueue({ type: 'next', index: 2 });
        queue.playQueueItem(1, 'online:netease:b');
        await settleQueue();
    });
    expect(queue.currentIndex).toBe(0);
    expect(queue.queue[1]).toBe(seed[2]);
    await act(async () => {
        queue.playQueueItem(1, 'online:netease:c');
        await settleQueue();
    });
    expect(queue.currentSong).toBe(seed[2]);
});

it('car auto-skips unplayable songs by default and system play advances a pending skip', async () => {
    const transport = createTransport();
    transport.audioRef.current = document.createElement('audio');
    const enabled = useAudioSettingsStore.getState().autoSkipUnplayable;
    useAudioSettingsStore.setState({ autoSkipUnplayable: false });
    try {
        mocks.loadTvSongAudio.mockRejectedValue(Object.assign(new TvPlaybackSourceError('taken-down'), {
            reason: 'taken-down', failure: { case: 'taken-down', operation: 'audio', facts: {} },
        }));
        await renderQueue(transport, true);
        await act(async () => {
            queue.playQueue(seed, 0);
            await settleQueue();
        });
        for (const index of [1, 2]) {
            expect(queue.skipSeconds).toBe(3);
            await act(async () => {
                queue.resumeCurrent();
                await settleQueue();
            });
            expect(queue.currentIndex).toBe(index);
        }
        expect(queue.skipSeconds).toBe(0);
        expect(mocks.loadTvSongAudio).toHaveBeenCalledTimes(3);
    } finally {
        act(() => useAudioSettingsStore.setState({ autoSkipUnplayable: enabled }));
    }
});

it('car keeps only the latest song audio and lyrics after 100 rapid track switches', async () => {
    const transport = createTransport();
    const catalog = Array.from({ length: 101 }, (_, idx) => ({
        id: `rapid-${idx}`,
        name: `Rapid ${idx}`,
        artists: [{ id: `a-${idx}`, name: `Artist ${idx}` }],
        album: { id: `al-${idx}`, name: `Album ${idx}`, picUrl: `https://example.com/${idx}.jpg` },
        durationMs: 200_000,
        sourceRef: { kind: 'online', providerId: 'netease', mediaId: `rapid-${idx}` },
    })) as unknown as SongResult[];

    const resolvers: Array<{ idx: number; resolve: () => void }> = [];
    mocks.loadTvSongAudio.mockImplementation((song: SongResult) => new Promise(resolve => {
        const idx = Number(String(song.id).replace('rapid-', ''));
        resolvers.push({
            idx,
            resolve: () => resolve({
                audioSrc: `https://cdn.example.com/${idx}.mp3`,
                blobUrl: null,
                song,
                localSong: null,
            }),
        });
    }));
    mocks.loadTvSongLyrics.mockImplementation(({ song, onLyrics }: { song: SongResult; onLyrics: (lyrics: unknown) => void }) => {
        onLyrics({ lines: [{ startTime: 0, endTime: 1, content: `Lyric ${song.id}` }] });
        return Promise.resolve();
    });

    await renderQueue(transport, true);
    act(() => {
        queue.playQueue(catalog, 0);
        for (let i = 1; i <= 100; i += 1) {
            queue.playQueueItem(i);
        }
    });

    // Resolve stale requests out of order, then the final 100th request.
    await act(async () => {
        for (const entry of resolvers) {
            if (entry.idx !== 100) entry.resolve();
        }
        await settleQueue();
    });
    expect(transport.loadSource).not.toHaveBeenCalled();

    await act(async () => {
        resolvers.find(entry => entry.idx === 100)?.resolve();
        await settleQueue();
    });
    expect(transport.loadSource).toHaveBeenCalledTimes(1);
    expect(transport.loadSource).toHaveBeenCalledWith('https://cdn.example.com/100.mp3', true, 0);
    expect(queue.currentIndex).toBe(100);
    expect(queue.currentSong?.id).toBe('rapid-100');
    expect((queue.lyrics?.lines[0] as unknown as { content?: string }).content).toBe('Lyric rapid-100');
});

it('car preserves entitlement-required failure without silent quality downgrade', async () => {
    const transport = createTransport();
    mocks.loadTvSongAudio.mockRejectedValue(Object.assign(new TvPlaybackSourceError('entitlement-required'), {
        reason: 'entitlement-required',
        failure: { case: 'entitlement-required', operation: 'audio', facts: {} },
    }));
    await renderQueue(transport, true);
    await act(async () => {
        queue.playQueue(seed, 0);
        await settleQueue();
    });
    expect(mocks.loadTvSongAudio).toHaveBeenCalledTimes(1);
    expect(mocks.loadTvSongAudio).toHaveBeenCalledWith(seed[0], 'hires', expect.any(Function), 0, null);
    expect(queue.sourceFailure?.case).toBe('entitlement-required');
});

describe('car cold media controls', () => {
    it('attaches to native playback when the song and queue caches are unavailable', async () => {
        const transport = createTransport();
        transport.currentTime.set = vi.fn();
        mocks.getFromCache.mockRejectedValue(new Error('unavailable'));
        vi.spyOn(carNativeAudio, 'readCarNativeSession').mockResolvedValue({
            request: 'active', songKey: 'online:netease:123', playing: true, position: 9,
            title: 'Song', artist: 'Artist', album: 'Album', duration: 60,
        });
        await renderQueue(transport, true);
        expect(queue.currentSong).toMatchObject({ name: 'Song', sourceRef: { providerId: 'netease', mediaId: '123' } });
        expect(transport.loadSource).toHaveBeenCalledWith('', true, 9, expect.objectContaining({ existingRequest: 'active' }));
        expect(vi.mocked(transport.loadSource).mock.calls[0][3]?.onWeakNetworkStall).toBeTypeOf('function');
        expect(mocks.loadTvSongAudio).not.toHaveBeenCalled();
    });

    it.each([true, false])('uses the live service instead of the launch preference (playing=%s)', async playing => {
        const transport = createTransport();
        const setClock = vi.fn();
        transport.currentTime.set = setClock;
        const songs = [onlineSong('stale'), onlineSong('active')];
        mocks.getFromCache.mockImplementation((key: string) => Promise.resolve(key === 'last_song' ? songs[0] : songs));
        vi.spyOn(carNativeAudio, 'readCarNativeSession').mockResolvedValue({
            request: 'running', songKey: 'online:netease:active', playing, position: 37,
            title: 'active', artist: '', album: '', duration: 60,
        });
        const previous = useCarPlaybackSettingsStore.getState().autoResumeOnLaunch;
        useCarPlaybackSettingsStore.setState({ autoResumeOnLaunch: !playing });
        try {
            await renderQueue(transport, true);
            expect(queue.currentIndex).toBe(1);
            expect(queue.currentSong?.id).toBe('active');
            expect(mocks.saveToCache).toHaveBeenCalledWith('last_song', songs[1]);
            expect(setClock).toHaveBeenCalledWith(37);
            expect(transport.loadSource).toHaveBeenCalledWith('', playing, 37, expect.objectContaining({
                existingRequest: 'running', songKey: 'online:netease:active',
            }));
            expect(mocks.loadTvSongAudio).not.toHaveBeenCalled();
            expect(transport.resume).not.toHaveBeenCalled();
            await act(async () => {
                queue.handleEnded();
                await settleQueue();
            });
            expect(mocks.loadTvSongAudio).toHaveBeenCalledTimes(playing ? 1 : 0);
        } finally {
            useCarPlaybackSettingsStore.setState({ autoResumeOnLaunch: previous });
        }
    });

    it.each([true, false])('keeps the last command during restore (pause=%s)', async paused => {
        const transport = createTransport();
        const song = onlineSong('saved');
        let finish!: (song: SongResult) => void;
        const saved = new Promise<SongResult>(resolve => { finish = resolve; });
        mocks.getFromCache.mockImplementation((key: string) => key === 'last_song' ? saved : Promise.resolve([song]));
        await renderQueue(transport, true);
        expect(queue.queueRestored).toBe(false);
        await act(async () => {
            queue.resumeCurrent();
            if (paused) queue.pause();
            finish(song);
        });
        expect(queue.queueRestored).toBe(true);
        expect(queue.currentSong?.id).toBe('saved');
        expect(transport.loadSource).toHaveBeenCalledTimes(paused ? 0 : 1);
    });
});
