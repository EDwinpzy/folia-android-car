// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCarRecommendSession } from '@/car/useCarRecommendSession';
import type { SongResult } from '@/types';
import type { PersonalFmLaunch } from '@/types/personalFm';

// Exercise the car menu session across navigation, playback changes, and a full remount.
const song = (id: number): SongResult => ({
    id, name: `Song ${id}`, artists: [], album: { id, name: 'Album' }, durationMs: 1000,
});
const launch: PersonalFmLaunch = { mode: 'DEFAULT', scene: null };

const makePlayer = () => {
    const state = {
        source: null as SongResult[] | null, queue: [] as SongResult[], index: -1,
        status: 'playing' as 'playing' | 'paused' | 'error',
    };
    const start = (songs: SongResult[], index: number) => {
        state.source = songs;
        state.queue = songs;
        state.index = index;
    };
    return {
        state,
        get queue() { return state.queue; },
        get currentIndex() { return state.index; },
        get status() { return state.status; },
        isCurrentQueue: (source: SongResult[]) => state.source === source,
        playQueue: vi.fn((songs: SongResult[], index: number = 0) => start(songs, index)),
        playPersonalFm: vi.fn((songs: SongResult[], _launch: PersonalFmLaunch, index: number = 0) => start(songs, index)),
        playQueueItem: vi.fn((index: number) => { state.index = index; }),
        prefetchPersonalFmBatch: vi.fn(),
        resumeCurrent: vi.fn(() => { state.status = 'playing'; }),
    };
};

const makeOnline = () => ({
    radioCards: [],
    playPersonalFm: vi.fn((selection: PersonalFmLaunch = launch) => Promise.resolve({
        songs: [song(1), song(2)], launch: selection,
    })),
    playDailyRecommendations: vi.fn(() => Promise.resolve([song(4), song(5)])),
    playRecommendedCollection: vi.fn(() => Promise.resolve([song(6), song(7)])),
    cancelRadioPlayback: vi.fn(),
});

let session: ReturnType<typeof useCarRecommendSession>;
let root: Root;
let container: HTMLDivElement;
let player: ReturnType<typeof makePlayer>;
let online: ReturnType<typeof makeOnline>;

const Harness = ({ owner }: { owner: string | null }) => {
    session = useCarRecommendSession({ owner, player, online });
    return null;
};
const render = (owner: string | null = 'account-a') => {
    act(() => root.render(createElement(Harness, { owner })));
};
const open = async (target: Parameters<typeof session.open>[0], refresh = false) => {
    await act(() => { session.open(target, refresh); return Promise.resolve(); });
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
    player = makePlayer();
    online = makeOnline();
    render();
});
afterEach(() => act(() => root.unmount()));

describe('car recommendation session', () => {
    it('plays and refreshes the personal exclusive collection as an ordinary queue', async () => {
        await open('personal-exclusive');
        expect(player.playQueue).toHaveBeenCalledWith([song(6), song(7)], 0);
        await open('personal-exclusive');
        expect(online.playRecommendedCollection).toHaveBeenCalledTimes(1);
        await open('personal-exclusive', true);
        expect(online.playRecommendedCollection).toHaveBeenLastCalledWith('personal-exclusive', true);
        expect(player.playQueue).toHaveBeenCalledTimes(1);
    });
    it('reopens the active queue without fetching or restarting playback', async () => {
        await open('guess-you-like');
        player.state.index = 1;
        render();
        online.cancelRadioPlayback.mockClear();
        await open('guess-you-like');
        expect(online.cancelRadioPlayback).toHaveBeenCalledOnce();
        expect(online.playPersonalFm).toHaveBeenCalledTimes(1);
        expect(player.playPersonalFm).toHaveBeenCalledTimes(1);
        expect(session.currentIndex).toBe(1);
        expect(session.queue.map(item => item.id)).toEqual([1, 2]);
        player.state.status = 'paused';
        render();
        await open('guess-you-like');
        expect(player.resumeCurrent).toHaveBeenCalledOnce();
        expect(player.playPersonalFm).toHaveBeenCalledTimes(1);
    });

    it('keeps FM additions and restores the same queue after other playback', async () => {
        await open('personal-fm');
        player.state.queue = [...player.queue, song(3)];
        player.state.index = 1;
        render();
        player.playQueue([song(9)]);
        render();
        expect(session.queue.map(item => item.id)).toEqual([1, 2, 3]);
        expect(session.currentIndex).toBe(-1);
        await open('personal-fm');
        expect(online.playPersonalFm).toHaveBeenCalledTimes(1);
        expect(player.playPersonalFm).toHaveBeenLastCalledWith([song(1), song(2), song(3)], launch, 1);
        player.playQueue([song(9)]);
        render();
        act(() => session.select(2));
        expect(player.playPersonalFm).toHaveBeenLastCalledWith([song(1), song(2), song(3)], launch, 2);
    });

    it('deduplicates pending opens and ignores a response after switching accounts', async () => {
        let finish: (value: { songs: SongResult[]; launch: PersonalFmLaunch }) => void = () => undefined;
        online.playPersonalFm.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        act(() => {
            session.open('guess-you-like');
            session.open('guess-you-like');
        });
        expect(online.playPersonalFm).toHaveBeenCalledTimes(1);
        render('account-b');
        await act(() => { finish({ songs: [song(8)], launch }); return Promise.resolve(); });
        expect(player.playPersonalFm).not.toHaveBeenCalled();
        await open('guess-you-like');
        expect(online.playPersonalFm).toHaveBeenCalledTimes(2);
    });

    it('allows a cancelled request to be retried before its response arrives', async () => {
        let finish: (value: { songs: SongResult[]; launch: PersonalFmLaunch }) => void = () => undefined;
        online.playPersonalFm.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        act(() => { session.open('personal-fm'); session.cancelPending(); });
        await open('personal-fm');
        await act(() => { finish({ songs: [song(8)], launch }); return Promise.resolve(); });
        expect(online.playPersonalFm).toHaveBeenCalledTimes(2);
        expect(player.playPersonalFm).toHaveBeenCalledTimes(1);
        expect(session.queue.map(item => item.id)).toEqual([1, 2]);
    });

    it('refreshes the selected list without interrupting the current song', async () => {
        await open('personal-fm');
        player.state.index = 1;
        render();
        online.playPersonalFm.mockResolvedValueOnce({ songs: [song(7), song(8)], launch });
        await open('personal-fm', true);
        expect(online.playPersonalFm).toHaveBeenLastCalledWith(undefined, { refresh: true });
        expect(player.playPersonalFm).toHaveBeenCalledTimes(1);
        expect(player.currentIndex).toBe(1);
        expect(session.queue.map(item => item.id)).toEqual([7, 8]);
        expect(session.currentIndex).toBe(-1);
        await open('personal-fm');
        expect(player.playPersonalFm).toHaveBeenCalledTimes(1);
        act(() => session.select(1));
        expect(player.playPersonalFm).toHaveBeenLastCalledWith([song(7), song(8)], launch, 1);
    });

    it('forces daily refresh and ignores superseded refresh responses', async () => {
        await open('daily');
        let finish: (songs: SongResult[]) => void = () => undefined;
        online.playDailyRecommendations.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        act(() => session.open('daily', true));
        online.playDailyRecommendations.mockResolvedValueOnce([song(10)]);
        await open('daily', true);
        await act(() => { finish([song(9)]); return Promise.resolve(); });
        expect(online.playDailyRecommendations).toHaveBeenLastCalledWith(true);
        expect(session.queue.map(item => item.id)).toEqual([10]);
        expect(player.playQueue).toHaveBeenCalledTimes(1);
    });

    it('fetches again after a full remount and caches each target separately', async () => {
        await open('daily');
        await open('personal-fm');
        await open('daily');
        expect(online.playDailyRecommendations).toHaveBeenCalledTimes(1);
        act(() => root.unmount());
        root = createRoot(container);
        render();
        await open('daily');
        expect(online.playDailyRecommendations).toHaveBeenCalledTimes(2);
    });
});
