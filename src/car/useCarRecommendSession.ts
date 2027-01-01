import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CarRecommendTarget } from '../stores/useCarPlaybackSettingsStore';
import type { SongResult } from '../types';
import type { PersonalFmLaunch } from '../types/personalFm';
import type { TvOnlineHomeModel } from '../tv/hooks/useTvOnlineHome';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { playCarRecommendTarget } from './carDiscoverCards';

// Keep each car recommendation queue for this WebView session, including FM additions.
type Recommendation = {
    source: SongResult[];
    songs: SongResult[];
    launch: PersonalFmLaunch | null;
    index: number;
    started: boolean;
};

type RecommendOnline = Pick<TvOnlineHomeModel,
    'radioCards' | 'playPersonalFm' | 'playDailyRecommendations' | 'playRecommendedCollection' | 'cancelRadioPlayback'>;
type RecommendPlayer = Pick<TvPlayerModel,
    'queue' | 'currentIndex' | 'status' | 'nativePlayPending' | 'recovering' | 'isCurrentQueue' |
    'playQueue' | 'playPersonalFm' | 'playQueueItem' | 'prefetchPersonalFmBatch' | 'resumeCurrent'>;

export const useCarRecommendSession = ({ owner, online, player }: {
    owner: string | null;
    online: RecommendOnline;
    player: RecommendPlayer;
}) => {
    const { isCurrentQueue, queue, currentIndex } = player;
    const entries = useRef(new Map<CarRecommendTarget, Recommendation>());
    const cacheOwner = useRef(owner);
    const requestId = useRef(0);
    const pending = useRef<CarRecommendTarget | null>(null);
    const [target, setTarget] = useState<CarRecommendTarget>('guess-you-like');
    const [loading, setLoading] = useState(false);
    const [, setRevision] = useState(0);

    const cancelPending = useCallback(() => {
        if (pending.current === null) return;
        requestId.current += 1;
        pending.current = null;
        setLoading(false);
    }, []);

    useLayoutEffect(() => {
        entries.current.clear();
        cacheOwner.current = owner;
        pending.current = null;
        setLoading(false);
        return () => {
            requestId.current += 1;
            pending.current = null;
        };
    }, [owner]);

    useLayoutEffect(() => {
        for (const entry of entries.current.values()) {
            if (!entry.started || !isCurrentQueue(entry.source)) continue;
            entry.songs = queue;
            entry.index = currentIndex;
        }
    }, [isCurrentQueue, queue, currentIndex]);

    const startEntry = (entry: Recommendation, index: number) => {
        online.cancelRadioPlayback();
        const firstPlay = !entry.started;
        entry.started = true;
        entry.source = entry.songs;
        entry.index = index;
        if (entry.launch) {
            player.playPersonalFm(entry.songs, entry.launch, index);
            if (firstPlay) player.prefetchPersonalFmBatch();
        }
        else player.playQueue(entry.songs, index);
    };

    const open = (next: CarRecommendTarget, refresh = false) => {
        if (owner === null) return;
        setTarget(next);
        if (pending.current === next && !refresh) return;
        if (pending.current !== null) {
            cancelPending();
            online.cancelRadioPlayback();
        }
        const saved = entries.current.get(next);
        if (saved && !refresh) {
            if (!saved.started) online.cancelRadioPlayback();
            else if (!player.isCurrentQueue(saved.source)) startEntry(saved, saved.index);
            else {
                online.cancelRadioPlayback();
                if ((player.status === 'paused' || player.status === 'error')
                    && !player.nativePlayPending && !player.recovering) player.resumeCurrent();
            }
            return;
        }

        const id = ++requestId.current;
        pending.current = next;
        setLoading(true);
        const receive = (songs: SongResult[], launch: PersonalFmLaunch | null, index = 0) => {
            if (id !== requestId.current || songs.length === 0) return;
            const keepPlaying = refresh && entries.current.has(next);
            const entry = { source: songs, songs, launch, index, started: false };
            entries.current.set(next, entry);
            if (!keepPlaying) startEntry(entry, index);
            setRevision(revision => revision + 1);
        };
        void playCarRecommendTarget({
            target: next,
            online,
            refresh,
            onPlayPersonalFm: (songs, launch) => receive(songs, launch),
            onPlayTracks: (songs, index) => receive(songs, null, index),
        }).catch((error: unknown) => {
            if (id === requestId.current) console.warn('[Car Recommend] Queue load failed', error);
        }).finally(() => {
            if (id !== requestId.current) return;
            pending.current = null;
            setLoading(false);
        });
    };

    const entry = cacheOwner.current === owner ? entries.current.get(target) : undefined;
    const active = Boolean(entry?.started && player.isCurrentQueue(entry.source));
    const select = (index: number) => {
        if (!entry) return;
        const songs = active ? player.queue : entry.songs;
        if (index < 0 || index >= songs.length) return;
        cancelPending();
        if (active) {
            online.cancelRadioPlayback();
            player.playQueueItem(index, getPlaybackSongKey(songs[index]));
        }
        else startEntry(entry, index);
    };

    return {
        target,
        loading,
        queue: active ? player.queue : entry?.songs ?? [],
        currentIndex: active ? player.currentIndex : -1,
        open,
        select,
        cancelPending,
    };
};
