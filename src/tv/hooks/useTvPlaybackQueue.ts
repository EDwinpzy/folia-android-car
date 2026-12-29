// src/tv/hooks/useTvPlaybackQueue.ts

import { watchCarNetwork } from '../../car/carNetworkRecovery';
import { matchCarQueue, readCarPosition, saveCarPosition, trackCarPosition } from '../../car/carPlaybackPosition';
import { getPlaybackSongKey } from '../../utils/appPlaybackGuards';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getFromCache, getLocalSong, saveToCache } from '../../services/db';
import { retireBlobUrl } from '../../services/playbackBlobUrls';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import {
    useOnlineProviderAccountStore,
    type OnlineProviderAccountState,
} from '../../stores/useOnlineProviderAccountStore';
import type { LyricData, SongResult } from '../../types';
import type { VisualizerBackgroundMode, VisualizerMode } from '../../types';
import type { PersonalFmLaunch } from '../../types/personalFm';
import type { TvAudioTransport } from './useTvAudioTransport';
import { isLocalPlaybackSong } from '../../utils/appPlaybackGuards';
import {
    DEFAULT_VISUALIZER_BACKGROUND_MODE,
    DEFAULT_VISUALIZER_MODE,
    isBuiltinVisualizerBackgroundMode,
    isBuiltinVisualizerMode,
} from '../../types/visualizerModes';
import type { TvPlayMode, TvPlaybackStatus } from '../model/tvTypes';
import { nextTvQueueStep, previousTvQueueStep } from '../model/tvQueueNavigation';
import {
    loadTvSongAudio,
    loadTvSongLyrics,
    TvPlaybackSourceError,
} from '../services/tvPlaybackSource';
import { loadTvPersonalFmBatch, TV_PERSONAL_FM_REFILL_THRESHOLD } from '../services/tvPersonalFm';

const TV_VISUALIZER_MODE_STORAGE_KEY = 'folia_tv_visualizer_mode';
const TV_BACKGROUND_MODE_STORAGE_KEY = 'folia_tv_background_mode';
const TV_PLAY_MODE_STORAGE_KEY = 'folia_tv_play_mode';
const TV_PLAY_MODES: readonly TvPlayMode[] = ['list', 'single', 'shuffle'];

const readVisualizerMode = (): VisualizerMode => {
    if (typeof localStorage === 'undefined') return DEFAULT_VISUALIZER_MODE;
    const stored = localStorage.getItem(TV_VISUALIZER_MODE_STORAGE_KEY);
    return isBuiltinVisualizerMode(stored) ? stored : DEFAULT_VISUALIZER_MODE;
};

const readBackgroundMode = (): VisualizerBackgroundMode => {
    if (typeof localStorage === 'undefined') return DEFAULT_VISUALIZER_BACKGROUND_MODE;
    const stored = localStorage.getItem(TV_BACKGROUND_MODE_STORAGE_KEY);
    return isBuiltinVisualizerBackgroundMode(stored)
        ? stored
        : DEFAULT_VISUALIZER_BACKGROUND_MODE;
};

const readPlayMode = (): TvPlayMode => {
    if (typeof localStorage === 'undefined') return 'list';
    const stored = localStorage.getItem(TV_PLAY_MODE_STORAGE_KEY);
    return TV_PLAY_MODES.find(mode => mode === stored) ?? 'list';
};

const pickShuffleIndex = (length: number, currentIndex: number): number => {
    if (length <= 1) return 0;
    const candidate = Math.floor(Math.random() * (length - 1));
    return candidate >= currentIndex ? candidate + 1 : candidate;
};

export type TvPlaybackQueueModel = {
    currentSong: SongResult | null;
    currentIndex: number;
    queue: SongResult[];
    lyrics: LyricData | null;
    status: TvPlaybackStatus;
    recovering: boolean;
    error: string | null;
    duration: number;
    isLyricsLoading: boolean;
    visualizerMode: VisualizerMode;
    backgroundMode: VisualizerBackgroundMode;
    playMode: TvPlayMode;
    playQueue: (songs: SongResult[], startIndex?: number) => void;
    playPersonalFm: (songs: SongResult[], launch: PersonalFmLaunch, startIndex?: number) => void;
    playQueueItem: (index: number) => void;
    togglePlayback: () => void;
    resumeCurrent: () => void;
    pause: () => void;
    next: () => void;
    handleEnded: () => void;
    previous: () => void;
    skipPrevious: () => void;
    cyclePlayMode: () => void;
    seekBy: (deltaSeconds: number) => void;
    seekTo: (seconds: number) => void;
    setVisualizerMode: (mode: VisualizerMode) => void;
    setBackgroundMode: (mode: VisualizerBackgroundMode) => void;
};

/**
 * TV's single-deck queue. Source resolution and lyric matching are shared with the phone app, but
 * TV keeps its own current/queue state instead of mounting App's large controller graph.
 */
export const useTvPlaybackQueue = (transport: TvAudioTransport, isCar = false): TvPlaybackQueueModel => {
    const audioQuality = useAudioSettingsStore(state => state.audioQuality);
    const activeProviderId = useOnlineProviderAccountStore(state => state.activeProviderId);
    const userId = useOnlineProviderAccountStore(state => {
        const providerId = state.activeProviderId;
        return state.accounts[providerId]?.user?.id ?? null;
    });
    const [queue, setQueue] = useState<SongResult[]>([]);
    const [currentIndex, setCurrentIndex] = useState(-1);
    const [tvSong, setTvSong] = useState<SongResult | null>(null);
    const [lyrics, setLyrics] = useState<LyricData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isLyricsLoading, setIsLyricsLoading] = useState(false);
    const [visualizerMode, setVisualizerModeState] = useState<VisualizerMode>(readVisualizerMode);
    const [backgroundMode, setBackgroundModeState] = useState<VisualizerBackgroundMode>(
        readBackgroundMode,
    );
    const [playMode, setPlayModeState] = useState<TvPlayMode>(readPlayMode);
    const queueRef = useRef<SongResult[]>([]);
    const indexRef = useRef(-1);
    const tvSongRef = useRef<SongResult | null>(null);
    const playModeRef = useRef<TvPlayMode>(playMode);
    const personalFmRef = useRef<PersonalFmLaunch | null>(null);
    const fmOwnerRef = useRef({ providerId: activeProviderId, userId });
    const fmGenerationRef = useRef(0);
    const fmFetchingRef = useRef(false);
    const fmPrefetchRef = useRef<{ length: number; index: number } | null>(null);
    const [fmRefillRevision, setFmRefillRevision] = useState(0);
    const fmWaitingIndexRef = useRef<number | null>(null);
    const requestIdRef = useRef(0);
    const restoredRef = useRef(false);
    const network = useRef<ReturnType<typeof watchCarNetwork>>(null);
    const [recovering, setRecovering] = useState(false);
    const wantsPlayback = useRef(false);
    const pendingPosition = useRef(0);
    const stopTracking = useRef<(() => void) | null>(null);
    const { audioRef, currentTime } = transport;
    useEffect(() => () => {
        stopTracking.current?.();
        network.current?.dispose();
    }, []);
    const mountedRef = useRef(true);
    const {
        reset,
        pause: pauseTransport,
        resume,
        seekBy: seekTransport,
        seekTo: seekTransportTo,
        loadSource,
        hasSource,
        fail,
    } = transport;

    const commitQueue = useCallback((songs: SongResult[], index: number) => {
        queueRef.current = songs;
        indexRef.current = index;
        setQueue(songs);
        setCurrentIndex(index);
    }, []);

    const setPersonalFmSession = useCallback((launch: PersonalFmLaunch | null) => {
        personalFmRef.current = launch;
        fmGenerationRef.current += 1;
        fmFetchingRef.current = false;
        fmPrefetchRef.current = null;
        fmWaitingIndexRef.current = null;
    }, []);

    const startPlayback = useCallback(function start(
        songs: SongResult[],
        startIndex: number,
        startSeconds = 0,
        attempt = 0,
    ): void {
        if (songs.length === 0) return;
        const boundedIndex = Math.max(0, Math.min(songs.length - 1, startIndex));
        const song = songs[boundedIndex];
        if (!song) return;

        fmWaitingIndexRef.current = null;
        const requestId = ++requestIdRef.current;
        const isCurrent = () => requestIdRef.current === requestId;
        commitQueue(songs, boundedIndex);
        tvSongRef.current = song;
        setTvSong(song);
        setLyrics(null);
        setError(null);
        setIsLyricsLoading(false);
        stopTracking.current?.();
        stopTracking.current = null;
        network.current?.dispose();
        network.current = null;
        setRecovering(attempt > 0);
        wantsPlayback.current = true;
        pendingPosition.current = startSeconds;
        if (isCar) saveCarPosition(getPlaybackSongKey(song), boundedIndex, startSeconds);
        reset();
        if (startSeconds > 0) currentTime.set(startSeconds);
        if (isCar && audioRef.current) {
            network.current = watchCarNetwork(audioRef.current, song, attempt, nextAttempt => {
                if (!isCurrent() || !wantsPlayback.current || fmWaitingIndexRef.current !== null) return;
                const audio = audioRef.current;
                const position = audio?.readyState ? audio.currentTime : currentTime.get();
                start(queueRef.current, indexRef.current, position, nextAttempt);
            }, setRecovering);
        }
        void Promise.all([
            saveToCache('last_song', song),
            saveToCache('last_queue', songs),
        ]).catch(() => undefined);

        void (async () => {
            try {
                const resolved = await loadTvSongAudio(song, audioQuality, isCurrent, isCar ? attempt : undefined);
                if (!isCurrent()) return;
                setRecovering(false);
                tvSongRef.current = resolved.song;
                setTvSong(resolved.song);
                retireBlobUrl(resolved.audioSrc);
                if (isCar && audioRef.current) {
                    stopTracking.current = trackCarPosition(audioRef.current, getPlaybackSongKey(song), boundedIndex, () => pendingPosition.current);
                }
                loadSource(resolved.audioSrc, !isCar || wantsPlayback.current, isCar ? currentTime.get() : 0);

                await loadTvSongLyrics({
                    song: resolved.song,
                    localSong: resolved.localSong,
                    userId,
                    isCurrent,
                    onLyrics: nextLyrics => {
                        if (isCurrent()) setLyrics(nextLyrics);
                    },
                    onLoadingChange: loading => {
                        if (isCurrent()) setIsLyricsLoading(loading);
                    },
                });
            } catch (loadError) {
                if (!isCurrent() || (loadError instanceof DOMException && loadError.name === 'AbortError')) return;
                const reason = loadError instanceof TvPlaybackSourceError
                    ? loadError.reason
                    : loadError instanceof Error
                        ? loadError.message
                        : 'unknown';
                setRecovering(false);
                setError(reason);
                setIsLyricsLoading(false);
                fail();
                if (reason === 'unreachable') network.current?.sourceFailed();
            }
        })();
    }, [audioQuality, audioRef, currentTime, isCar, commitQueue, fail, loadSource, reset, userId]);

    const playQueue = useCallback((songs: SongResult[], startIndex = 0) => {
        if (songs.length === 0) return;
        setPersonalFmSession(null);
        startPlayback(songs, startIndex);
    }, [setPersonalFmSession, startPlayback]);

    const playPersonalFm = useCallback((
        songs: SongResult[],
        launch: PersonalFmLaunch,
        startIndex = 0,
    ) => {
        if (songs.length === 0) return;
        setPersonalFmSession(launch);
        startPlayback(songs, startIndex);
    }, [setPersonalFmSession, startPlayback]);

    const playQueueItem = useCallback((index: number) => {
        const songs = queueRef.current;
        if (index < 0 || index >= songs.length) return;
        startPlayback(songs, index);
    }, [startPlayback]);

    const extendPersonalFm = useCallback(async (advanceAtTail: boolean) => {
        const launch = personalFmRef.current;
        if (!launch) return;
        if (advanceAtTail) {
            if (network.current) {
                requestIdRef.current += 1;
                network.current.dispose();
                network.current = null;
                wantsPlayback.current = false;
                setRecovering(false);
                setIsLyricsLoading(false);
            }
            fmWaitingIndexRef.current = indexRef.current;
        }
        if (fmFetchingRef.current) return;

        fmFetchingRef.current = true;
        const generation = fmGenerationRef.current;
        const isCurrent = () => {
            const account = useOnlineProviderAccountStore.getState();
            const accounts: Partial<Record<string, OnlineProviderAccountState>> = account.accounts;
            return mountedRef.current && generation === fmGenerationRef.current
                && account.activeProviderId === activeProviderId
                && (accounts[activeProviderId]?.user?.id ?? null) === userId;
        };
        const base = queueRef.current;
        const startedAt = indexRef.current;
        fmPrefetchRef.current = { length: base.length, index: startedAt };
        try {
            const fresh = await loadTvPersonalFmBatch(launch, base, isCurrent);
            if (!isCurrent()) return;

            const waitingForNext = fmWaitingIndexRef.current === indexRef.current;
            if (fresh.length === 0) {
                if (waitingForNext) setError('personal-fm-empty');
                return;
            }
            const extended = [...base, ...fresh];
            if (waitingForNext) {
                startPlayback(extended, base.length);
            } else {
                commitQueue(extended, indexRef.current);
                void saveToCache('last_queue', extended).catch(() => undefined);
            }
        } catch (error) {
            if (!isCurrent()) return;
            console.warn('[TV FM] next batch failed', error);
            if (fmWaitingIndexRef.current === indexRef.current) setError('personal-fm-unavailable');
        } finally {
            if (isCurrent()) {
                fmFetchingRef.current = false;
                fmWaitingIndexRef.current = null;
                if (queueRef.current === base && indexRef.current > startedAt) {
                    setFmRefillRevision(revision => revision + 1);
                }
            }
        }
    }, [activeProviderId, commitQueue, startPlayback, userId]);

    const pause = useCallback(() => {
        fmWaitingIndexRef.current = null;
        wantsPlayback.current = false;
        network.current?.pause();
        setRecovering(false);
        pauseTransport();
    }, [pauseTransport]);

    const resumeCurrent = useCallback(() => {
        if (!tvSongRef.current) return;
        fmWaitingIndexRef.current = null;
        wantsPlayback.current = true;
        network.current?.resume();
        if (hasSource && queueRef.current.length > 0 && !(isCar && audioRef.current?.error)) {
            void resume();
            return;
        }
        startPlayback(queueRef.current, indexRef.current, isCar ? currentTime.get() : 0);
    }, [audioRef, currentTime, hasSource, isCar, resume, startPlayback]);

    const togglePlayback = useCallback(() => {
        if (transport.status === 'playing' || recovering) {
            pause();
            return;
        }
        resumeCurrent();
    }, [pause, recovering, resumeCurrent, transport.status]);

    const next = useCallback(() => {
        const songs = queueRef.current;
        if (personalFmRef.current === null && playModeRef.current === 'shuffle' && songs.length > 1) {
            startPlayback(songs, pickShuffleIndex(songs.length, indexRef.current));
            return;
        }
        const step = nextTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
        );
        if (step.type === 'play') startPlayback(songs, step.index);
        else if (step.type === 'fetch-personal-fm') void extendPersonalFm(true);
    }, [extendPersonalFm, startPlayback]);

    const handleEnded = useCallback(() => {
        if (personalFmRef.current === null && playModeRef.current === 'single' && queueRef.current.length > 0) {
            fmWaitingIndexRef.current = null;
            if (hasSource) {
                seekTransportTo(0);
                void resume();
            } else {
                startPlayback(queueRef.current, indexRef.current);
            }
            return;
        }
        next();
    }, [hasSource, next, resume, seekTransportTo, startPlayback]);

    const seekTo = useCallback((seconds: number) => {
        fmWaitingIndexRef.current = null;
        seekTransportTo(seconds);
        const song = indexRef.current >= 0 ? queueRef.current[indexRef.current] : undefined;
        if (isCar && song && Number.isFinite(seconds)) {
            pendingPosition.current = currentTime.get();
            saveCarPosition(getPlaybackSongKey(song), indexRef.current, pendingPosition.current);
        }
    }, [currentTime, isCar, seekTransportTo]);

    const seekBy = useCallback((deltaSeconds: number) => {
        fmWaitingIndexRef.current = null;
        if (isCar && !audioRef.current?.readyState) seekTo(currentTime.get() + deltaSeconds);
        else seekTransport(deltaSeconds);
    }, [audioRef, currentTime, isCar, seekTo, seekTransport]);

    const previous = useCallback(() => {
        const position = transport.currentTime.get();
        if (position > 3) {
            fmWaitingIndexRef.current = null;
            seekBy(-position);
            return;
        }
        const songs = queueRef.current;
        if (personalFmRef.current === null && playModeRef.current === 'shuffle' && songs.length > 1) {
            startPlayback(songs, pickShuffleIndex(songs.length, indexRef.current));
            return;
        }
        const step = previousTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
        );
        if (step.type === 'play') startPlayback(songs, step.index);
    }, [seekBy, startPlayback, transport.currentTime]);

    const skipPrevious = useCallback(() => {
        const songs = queueRef.current;
        if (personalFmRef.current === null && playModeRef.current === 'shuffle' && songs.length > 1) {
            startPlayback(songs, pickShuffleIndex(songs.length, indexRef.current));
            return;
        }
        const step = previousTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
        );
        if (step.type === 'play') startPlayback(songs, step.index);
    }, [startPlayback]);

    const cyclePlayMode = useCallback(() => {
        const current = playModeRef.current;
        const nextMode = TV_PLAY_MODES[(TV_PLAY_MODES.indexOf(current) + 1) % TV_PLAY_MODES.length];
        playModeRef.current = nextMode;
        setPlayModeState(nextMode);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(TV_PLAY_MODE_STORAGE_KEY, nextMode);
        }
    }, []);

    const setVisualizerMode = useCallback((mode: VisualizerMode) => {
        if (!isBuiltinVisualizerMode(mode)) return;
        setVisualizerModeState(mode);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(TV_VISUALIZER_MODE_STORAGE_KEY, mode);
        }
    }, []);

    const setBackgroundMode = useCallback((mode: VisualizerBackgroundMode) => {
        if (!isBuiltinVisualizerBackgroundMode(mode)) return;
        setBackgroundModeState(mode);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(TV_BACKGROUND_MODE_STORAGE_KEY, mode);
        }
    }, []);

    useEffect(() => {
        if (restoredRef.current) return;
        restoredRef.current = true;
        void Promise.all([
            getFromCache<SongResult>('last_song'),
            getFromCache<SongResult[]>('last_queue'),
        ]).then(([lastSong, lastQueue]) => {
            if (
                !mountedRef.current
                || !lastSong
                || tvSongRef.current
                || queueRef.current.length > 0
            ) return;
            const cachedQueue = Array.isArray(lastQueue) && lastQueue.length > 0 ? lastQueue : [lastSong];
            const carMatch = isCar ? matchCarQueue(lastSong, cachedQueue) : null;
            const restoredQueue = carMatch?.queue ?? cachedQueue;
            const bookmark = isCar ? readCarPosition(lastSong, restoredQueue) : null;
            if (bookmark) currentTime.set(bookmark.seconds);
            const restoredIndex = bookmark?.index ?? carMatch?.index ?? Math.max(0, restoredQueue.findIndex(song => (
                isLocalPlaybackSong(song) && isLocalPlaybackSong(lastSong)
                    ? song.localRef?.songId === lastSong.localRef?.songId
                    : song.id === lastSong.id
            )));
            commitQueue(restoredQueue, restoredIndex);
            tvSongRef.current = lastSong;
            setTvSong(lastSong);
            const restoreRequestId = requestIdRef.current;
            const isRestoreCurrent = () => (
                mountedRef.current
                && requestIdRef.current === restoreRequestId
                && tvSongRef.current === lastSong
            );
            void (async () => {
                const localSong = isLocalPlaybackSong(lastSong) && lastSong.localRef?.songId
                    ? (await getLocalSong(lastSong.localRef.songId)) ?? null
                    : null;
                await loadTvSongLyrics({
                    song: lastSong,
                    localSong,
                    userId,
                    isCurrent: isRestoreCurrent,
                    onLyrics: nextLyrics => {
                        if (isRestoreCurrent()) setLyrics(nextLyrics);
                    },
                    onLoadingChange: loading => {
                        if (isRestoreCurrent()) setIsLyricsLoading(loading);
                    },
                });
            })().catch(() => undefined);
        }).catch(() => undefined);
    }, [commitQueue, currentTime, isCar, userId]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            requestIdRef.current += 1;
            pause();
        };
    }, [pause]);

    useEffect(() => {
        const owner = fmOwnerRef.current;
        if (owner.providerId === activeProviderId && owner.userId === userId) return;
        fmOwnerRef.current = { providerId: activeProviderId, userId };
        if (personalFmRef.current !== null) setPersonalFmSession(null);
    }, [activeProviderId, setPersonalFmSession, userId]);

    useEffect(() => {
        const attempt = fmPrefetchRef.current;
        if (
            personalFmRef.current === null
            || currentIndex < 0
            || queue.length - currentIndex > TV_PERSONAL_FM_REFILL_THRESHOLD
            || (attempt?.length === queue.length && attempt.index >= currentIndex)
        ) return;
        void extendPersonalFm(false);
    }, [currentIndex, extendPersonalFm, fmRefillRevision, queue]);

    return {
        currentSong: tvSong,
        currentIndex,
        queue,
        lyrics,
        status: transport.status,
        recovering,
        error,
        duration: transport.duration,
        isLyricsLoading,
        visualizerMode,
        backgroundMode,
        playMode,
        playQueue,
        playPersonalFm,
        playQueueItem,
        togglePlayback,
        resumeCurrent,
        pause,
        next,
        handleEnded,
        previous,
        skipPrevious,
        cyclePlayMode,
        seekBy,
        seekTo,
        setVisualizerMode,
        setBackgroundMode,
    };
};
