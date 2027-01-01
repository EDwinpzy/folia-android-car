// src/tv/hooks/useTvPlaybackQueue.ts

import { consumeBootResume } from '../../car/androidCarSettings';
import { prebufferCarAudio, readCarNativeSession, songFromCarSession } from '../../car/carNativeAudio';
import { sendCarBackgroundQueue } from '../../car/carBackgroundQueue';
import { carFailureNext } from '../../car/carFailureSkip';
import { isCarWeakConnection, watchCarNetwork } from '../../car/carNetworkRecovery';
import { editUpcomingCarQueue, type CarQueueEdit } from '../../car/carQueueEdit';
import { matchCarQueue, readCarPosition, saveCarPosition, trackCarPosition } from '../../car/carPlaybackPosition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getFromCache, getLocalSong, saveToCache } from '../../services/db';
import { syncCarSettingsToNativeBackup } from '../../services/carSettingsBackup';
import {
    applyCloudEmbeddedCover,
    isCloudVariantSong,
    probeCloudEmbeddedMetadata,
} from '../../services/onlineMusic/cloudEmbeddedMetadata';
import { omni } from '../../services/onlineMusic/omni';
import { retireBlobUrl } from '../../services/playbackBlobUrls';
import { resolvePrefetchAudioUrl, type PrefetchedAudioUrl } from '../../services/prefetchAudioUrl';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import { useCarPlaybackSettingsStore } from '../../stores/useCarPlaybackSettingsStore';
import {
    useOnlineProviderAccountStore,
    type OnlineProviderAccountState,
} from '../../stores/useOnlineProviderAccountStore';
import type { LyricData, SongResult } from '../../types';
import type { VisualizerBackgroundMode, VisualizerMode } from '../../types';
import type { PersonalFmLaunch } from '../../types/personalFm';
import type { AudioQualityPreference } from '../../types/onlineMusic';
import type { TvAudioTransport } from './useTvAudioTransport';
import { getOnlineProviderIdForSong, getPlaybackSongKey, isLocalPlaybackSong, isOnlinePlaybackSong } from '../../utils/appPlaybackGuards';
import { mediaFailureOf, onlineFailureOf, type OnlineFailure } from '../../services/onlineMusic/failure/onlineFailureCase';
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
const CAR_PREFETCH_WINDOW_SECONDS = 24;
const CAR_PREFETCH_MAX_AGE_MS = 30_000;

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
    skipSeconds: number;
    error: string | null;
    sourceFailure?: OnlineFailure;
    handleMediaError: (media: { code?: number; message?: string } | null) => void;
    duration: number;
    isLyricsLoading: boolean;
    queueRestored: boolean;
    readPlaybackRevision: () => number;
    isCurrentQueue: (source: SongResult[]) => boolean;
    syncExternalCarPlayback: (playing: boolean) => void;
    visualizerMode: VisualizerMode;
    backgroundMode: VisualizerBackgroundMode;
    playMode: TvPlayMode;
    playQueue: (songs: SongResult[], startIndex?: number) => void;
    playPersonalFm: (songs: SongResult[], launch: PersonalFmLaunch, startIndex?: number) => void;
    prefetchPersonalFmBatch: () => void;
    playQueueItem: (index: number, expectedSongKey?: string) => void;
    editCarQueue: (edit: CarQueueEdit) => void;
    canEditCarQueue: boolean;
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
    const audioQuality = useAudioSettingsStore(state => isCar ? 'hires' : state.audioQuality);
    const activeProviderId = useOnlineProviderAccountStore(state => state.activeProviderId);
    const userId = useOnlineProviderAccountStore(state => {
        const providerId = state.activeProviderId;
        return state.accounts[providerId]?.user?.id ?? null;
    });
    const [queue, setQueue] = useState<SongResult[]>([]);
    const [currentIndex, setCurrentIndex] = useState(-1);
    const [tvSong, setTvSong] = useState<SongResult | null>(null);
    const [lyrics, setLyrics] = useState<LyricData | null>(null);
    const [sourceFailure, setSourceFailure] = useState<OnlineFailure>();
    const [error, setError] = useState<string | null>(null);
    const [isLyricsLoading, setIsLyricsLoading] = useState(false);
    const [visualizerMode, setVisualizerModeState] = useState<VisualizerMode>(readVisualizerMode);
    const [backgroundMode, setBackgroundModeState] = useState<VisualizerBackgroundMode>(
        readBackgroundMode,
    );
    const [playMode, setPlayModeState] = useState<TvPlayMode>(readPlayMode);
    const queueRef = useRef<SongResult[]>([]);
    const queueSourceRef = useRef<SongResult[] | null>(null);
    // Queue extensions and metadata updates keep the identity of the originally selected queue.
    const isCurrentQueue = useCallback((source: SongResult[]) => queueSourceRef.current === source, []);
    const currentStatusRef = useRef(transport.status);
    const carPrefetchRef = useRef<{
        song: SongResult;
        songKey: string;
        quality: AudioQualityPreference;
        account: string;
        audio: PrefetchedAudioUrl;
        audioUrlFetchedAt: number;
    } | null>(null);
    const plannedShuffleNextRef = useRef<{
        queue: SongResult[];
        fromIndex: number;
        nextIndex: number;
    } | null>(null);
    const prefetchAccount = JSON.stringify([activeProviderId, userId]);
    const indexRef = useRef(-1);
    const tvSongRef = useRef<SongResult | null>(null);
    const playModeRef = useRef<TvPlayMode>(playMode);
    const personalFmRef = useRef<PersonalFmLaunch | null>(null);
    const [personalFmActive, setPersonalFmActive] = useState(false);
    const fmOwnerRef = useRef({ providerId: activeProviderId, userId });
    const fmGenerationRef = useRef(0);
    const fmFetchingRef = useRef(false);
    const fmPrefetchRef = useRef<{ length: number; index: number } | null>(null);
    const [fmRefillRevision, setFmRefillRevision] = useState(0);
    const fmWaitingIndexRef = useRef<number | null>(null);
    const requestIdRef = useRef(0);
    const playbackRevisionRef = useRef(0);
    const readPlaybackRevision = useCallback(() => playbackRevisionRef.current, []);
    const restoredRef = useRef(false);
    const [queueRestored, setQueueRestored] = useState(false);
    const playBeforeRestore = useRef(false);
    const network = useRef<ReturnType<typeof watchCarNetwork>>(null);
    const [skipSeconds, setSkipSeconds] = useState(0);
    const advanceFailed = useRef<(() => void) | null>(null);
    const skipTimer = useRef<number | undefined>(undefined);
    const cancelSkip = useCallback(() => {
        window.clearInterval(skipTimer.current);
        skipTimer.current = undefined;
        advanceFailed.current = null;
        setSkipSeconds(0);
    }, []);
    useEffect(() => {
        if (!isCar || playMode === 'single') cancelSkip();
    }, [cancelSkip, isCar, playMode]);
    const [recovering, setRecovering] = useState(false);
    const wantsPlayback = useRef(false);
    const pendingPosition = useRef(0);
    const stopTracking = useRef<(() => void) | null>(null);
    const { audioRef, currentTime } = transport;
    useEffect(() => () => {
        window.clearInterval(skipTimer.current);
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
        setPersonalFmActive(launch !== null);
        fmGenerationRef.current += 1;
        fmFetchingRef.current = false;
        fmPrefetchRef.current = null;
        fmWaitingIndexRef.current = null;
    }, []);

    const resolvePlannedShuffleNext = useCallback((songs: SongResult[], fromIndex: number): number => {
        const planned = plannedShuffleNextRef.current;
        if (
            planned
            && planned.queue === songs
            && planned.fromIndex === fromIndex
            && planned.nextIndex >= 0
            && planned.nextIndex < songs.length
            && planned.nextIndex !== fromIndex
        ) {
            return planned.nextIndex;
        }
        const nextIndex = pickShuffleIndex(songs.length, fromIndex);
        plannedShuffleNextRef.current = { queue: songs, fromIndex, nextIndex };
        return nextIndex;
    }, []);

    const startPlayback = useCallback(function start(
        songs: SongResult[],
        startIndex: number,
        startSeconds = 0,
        attempt = 0,
        failed: readonly number[] = [],
        requestedQuality: AudioQualityPreference = audioQuality,
    ): void {
        if (songs.length === 0) return;
        const boundedIndex = Math.max(0, Math.min(songs.length - 1, startIndex));
        const song = songs[boundedIndex];
        if (!song) return;

        fmWaitingIndexRef.current = null;
        cancelSkip();
        plannedShuffleNextRef.current = null;
        if (attempt === 0) playbackRevisionRef.current += 1;
        const requestId = ++requestIdRef.current;
        const isCurrent = () => requestIdRef.current === requestId;
        const nextLowerQuality = (lastAttempt: boolean) => {
            const provider = getOnlineProviderIdForSong(song);
            if (!provider) return undefined;
            const levels = omni.getAudioQualityLevels(provider);
            const index = levels.indexOf(omni.resolveAudioQuality(provider, requestedQuality));
            return index > 0 ? levels[lastAttempt ? 0 : index - 1] : undefined;
        };
        const retryWithLowerQuality = (position: number) => {
            if (!isCar || attempt >= 3 || !isCurrent() || !wantsPlayback.current) return false;
            const lower = nextLowerQuality(attempt + 1 >= 3);
            if (!lower) return false;
            start(queueRef.current, indexRef.current, position, attempt + 1, failed, lower);
            return true;
        };
        commitQueue(songs, boundedIndex);
        tvSongRef.current = song;
        setTvSong(song);
        setLyrics(null);
        setError(null);
        setSourceFailure(undefined);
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
                // Use a lower tier for this track after repeated failures on a weak link.
                const retryQuality = nextAttempt >= 2 && (audio?.error?.code === 4 || isCarWeakConnection())
                    ? nextLowerQuality(nextAttempt >= 3) ?? requestedQuality
                    : requestedQuality;
                start(queueRef.current, indexRef.current, position, nextAttempt, failed, retryQuality);
            }, setRecovering);
        }
        void Promise.all([
            saveToCache('last_song', song),
            saveToCache('last_queue', songs),
        ]).catch(() => undefined);

        // Keep skip decisions bound to this request, including late decoder failures.
        const scheduleSkip = (failure: OnlineFailure) => {
            if (!isCar || !isCurrent() || !wantsPlayback.current || skipTimer.current !== undefined) return;
            const visited = [...(songs === queueRef.current ? failed : []), boundedIndex];
            const chooseTarget = () => {
                if (isOnlinePlaybackSong(song) && !navigator.onLine) return null;
                return carFailureNext(failure, playModeRef.current, personalFmRef.current !== null,
                    queueRef.current.length, visited);
            };
            if (chooseTarget() === null) return;
            let seconds = 3;
            setSkipSeconds(seconds);
            advanceFailed.current = () => {
                if (!isCurrent() || !wantsPlayback.current) {
                    cancelSkip();
                    return;
                }
                const target = chooseTarget();
                if (target === null) cancelSkip();
                else start(queueRef.current, target, 0, 0, visited);
            };
            skipTimer.current = window.setInterval(() => {
                seconds -= 1;
                if (seconds > 0) setSkipSeconds(seconds);
                else advanceFailed.current?.();
            }, 1000);
        };

        void (async () => {
            try {
                const cached = carPrefetchRef.current;
                carPrefetchRef.current = null;
                const songKey = getPlaybackSongKey(song);
                const prefetched = isCar && attempt === 0 && cached?.songKey === songKey
                    && cached.account === prefetchAccount
                    && cached.quality === requestedQuality
                    && Date.now() - cached.audioUrlFetchedAt < CAR_PREFETCH_MAX_AGE_MS
                    ? { ...cached.audio, audioUrlFetchedAt: cached.audioUrlFetchedAt }
                    : null;
                const resolved = await loadTvSongAudio(song, requestedQuality, isCurrent, isCar ? attempt : undefined, prefetched);
                if (!isCurrent()) return;
                setRecovering(false);
                tvSongRef.current = resolved.song;
                setTvSong(resolved.song);
                retireBlobUrl(resolved.blobUrl);
                if (isCar && audioRef.current) {
                    const audio = audioRef.current;
                    const detach = trackCarPosition(audio, getPlaybackSongKey(song), boundedIndex, () => pendingPosition.current);
                    const onDecodeError = () => {
                        if (!isCurrent() || !audio.error || audio.error.code === 1) return;
                        if (audio.error.code === 3 && retryWithLowerQuality(currentTime.get())) return;
                        const problem = mediaFailureOf(audio.error, getOnlineProviderIdForSong(song) ?? undefined);
                        setSourceFailure(problem);
                        if (audio.error.code === 3 || (audio.error.code === 4
                            && (isLocalPlaybackSong(song) || network.current?.exhausted()))) {
                            scheduleSkip(problem);
                        }
                    };
                    audio.addEventListener('error', onDecodeError);
                    stopTracking.current = () => {
                        detach();
                        audio.removeEventListener('error', onDecodeError);
                    };
                }
                let savedPosition = startSeconds;
                const carNative = isCar && (isLocalPlaybackSong(song) || (
                    resolved.audioSrc.startsWith('http://127.0.0.1:')
                    && resolved.audioSrc.includes('/remote-audio/'))) ? {
                        songKey: getPlaybackSongKey(song),
                        onWeakNetworkStall: isOnlinePlaybackSong(song) ? retryWithLowerQuality : undefined,
                        onPosition: (seconds: number) => {
                            pendingPosition.current = seconds;
                            if (seconds !== 0 && Math.abs(seconds - savedPosition) < 1) return;
                            if (seconds === savedPosition) return;
                            savedPosition = seconds;
                            saveCarPosition(getPlaybackSongKey(song), boundedIndex, seconds);
                        },
                    } : undefined;
                const autoPlay = !isCar || wantsPlayback.current;
                const position = isCar ? currentTime.get() : 0;
                if (carNative) loadSource(resolved.audioSrc, autoPlay, position, carNative);
                else loadSource(resolved.audioSrc, autoPlay, position);

                if (isCloudVariantSong(resolved.song) && !resolved.song.album?.coverUrl) {
                    const targetKey = getPlaybackSongKey(resolved.song);
                    void probeCloudEmbeddedMetadata(resolved.song, resolved.audioSrc).then(embedded => {
                        if (!embedded?.coverDataUrl || !isCurrent()) return;
                        const updatedSong = applyCloudEmbeddedCover(tvSongRef.current ?? resolved.song, embedded);
                        tvSongRef.current = updatedSong;
                        setTvSong(updatedSong);
                        setQueue(current => current.map(item => (
                            getPlaybackSongKey(item) === targetKey
                                ? applyCloudEmbeddedCover(item, embedded)
                                : item
                        )));
                    });
                }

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
                if (reason === 'no-audio' && loadError instanceof TvPlaybackSourceError
                    && !loadError.failure?.facts.signedOut && retryWithLowerQuality(currentTime.get())) return;
                setRecovering(false);
                setSourceFailure(loadError instanceof TvPlaybackSourceError
                    ? loadError.failure
                    : isLocalPlaybackSong(song)
                        ? undefined
                        : onlineFailureOf(
                            { operation: 'audio', providerId: getOnlineProviderIdForSong(song) ?? undefined },
                            { error: loadError },
                        ));
                setError(reason);
                setIsLyricsLoading(false);
                fail();
                if (reason === 'unreachable') network.current?.sourceFailed();
                if (loadError instanceof TvPlaybackSourceError) {
                    if (loadError.failure) scheduleSkip(loadError.failure);
                    else if (reason === 'local-file-unavailable' || reason === 'local-record-missing') {
                        scheduleSkip({ case: 'audio-unplayable', operation: 'media', facts: {} });
                    }
                }
            }
        })();
    }, [audioQuality, audioRef, cancelSkip, currentTime, isCar, commitQueue, fail, loadSource, prefetchAccount, reset, userId]);

    const playQueue = useCallback((songs: SongResult[], startIndex = 0) => {
        if (songs.length === 0) return;
        queueSourceRef.current = songs;
        setPersonalFmSession(null);
        startPlayback(songs, startIndex);
    }, [setPersonalFmSession, startPlayback]);

    const playPersonalFm = useCallback((
        songs: SongResult[],
        launch: PersonalFmLaunch,
        startIndex = 0,
    ) => {
        if (songs.length === 0) return;
        queueSourceRef.current = songs;
        setPersonalFmSession(launch);
        startPlayback(songs, startIndex);
    }, [setPersonalFmSession, startPlayback]);

    const playQueueItem = useCallback((index: number, expectedSongKey?: string) => {
        const songs = queueRef.current;
        if (index < 0 || index >= songs.length) return;
        if (expectedSongKey !== undefined && expectedSongKey !== getPlaybackSongKey(songs[index])) return;
        startPlayback(songs, index);
    }, [startPlayback]);

    const extendPersonalFm = useCallback(async (advanceAtTail: boolean) => {
        const launch = personalFmRef.current;
        if (!launch) return;
        if (advanceAtTail) {
            cancelSkip();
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
    }, [activeProviderId, cancelSkip, commitQueue, startPlayback, userId]);

    const prefetchPersonalFmBatch = useCallback(() => {
        if (personalFmRef.current !== null) void extendPersonalFm(false);
    }, [extendPersonalFm]);

    const syncExternalCarPlayback = useCallback((playing: boolean) => {
        playbackRevisionRef.current += 1;
        wantsPlayback.current = playing;
        playBeforeRestore.current = false;
        cancelSkip();
        fmWaitingIndexRef.current = null;
        if (playing) network.current?.resume();
        else {
            network.current?.pause();
            setRecovering(false);
        }
    }, [cancelSkip]);

    const pause = useCallback(() => {
        syncExternalCarPlayback(false);
        pauseTransport();
    }, [syncExternalCarPlayback, pauseTransport]);

    const handleMediaError = useCallback((media: { code?: number; message?: string } | null) => {
        setSourceFailure(mediaFailureOf(media, getOnlineProviderIdForSong(tvSongRef.current) ?? undefined));
        setError('media-error');
    }, []);

    const resumeCurrent = useCallback(() => {
        playbackRevisionRef.current += 1;
        // Explicit system Play advances the pending skip without restarting the failed track.
        if (advanceFailed.current) {
            advanceFailed.current();
            return;
        }
        if (!tvSongRef.current) {
            if (isCar) playBeforeRestore.current = true;
            return;
        }
        fmWaitingIndexRef.current = null;
        wantsPlayback.current = true;
        network.current?.resume();
        if (hasSource && transport.status !== 'error' && queueRef.current.length > 0 && !(isCar && audioRef.current?.error)) {
            void resume();
            return;
        }
        startPlayback(queueRef.current, indexRef.current, isCar ? currentTime.get() : 0);
    }, [audioRef, currentTime, hasSource, isCar, resume, startPlayback, transport.status]);

    const togglePlayback = useCallback(() => {
        if (transport.status === 'playing' || transport.nativePlayPending || recovering || skipSeconds > 0) {
            pause();
            return;
        }
        resumeCurrent();
    }, [pause, recovering, resumeCurrent, skipSeconds, transport.nativePlayPending, transport.status]);

    const next = useCallback(() => {
        const songs = queueRef.current;
        if (personalFmRef.current === null && playModeRef.current === 'shuffle' && songs.length > 1) {
            const nextIndex = resolvePlannedShuffleNext(songs, indexRef.current);
            plannedShuffleNextRef.current = null;
            startPlayback(songs, nextIndex);
            return;
        }
        const step = nextTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
        );
        if (step.type === 'play') startPlayback(songs, step.index);
        else if (step.type === 'fetch-personal-fm') void extendPersonalFm(true);
    }, [extendPersonalFm, resolvePlannedShuffleNext, startPlayback]);

    const handleEnded = useCallback(() => {
        if (isCar && !wantsPlayback.current) return;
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
    }, [hasSource, isCar, next, resume, seekTransportTo, startPlayback]);

    const seekTo = useCallback((seconds: number) => {
        if (isCar) playbackRevisionRef.current += 1;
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
        plannedShuffleNextRef.current = null;
        carPrefetchRef.current = null;
        setPlayModeState(nextMode);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(TV_PLAY_MODE_STORAGE_KEY, nextMode);
            if (isCar) syncCarSettingsToNativeBackup();
        }
    }, [isCar]);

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
        const initialRevision = playbackRevisionRef.current;
        void Promise.all([
            getFromCache<SongResult>('last_song').catch(() => null),
            getFromCache<SongResult[]>('last_queue').catch(() => null),
            isCar ? consumeBootResume() : false,
            isCar ? readCarNativeSession() : null,
        ]).then(([savedSong, lastQueue, bootResume, live]) => {
            const lastSong = live && (!savedSong || getPlaybackSongKey(savedSong) !== live.songKey)
                ? lastQueue?.find(item => getPlaybackSongKey(item) === live.songKey) ?? songFromCarSession(live)
                : savedSong;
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
            if (live || bookmark) currentTime.set(live?.position ?? bookmark?.seconds ?? 0);
            const restoredIndex = bookmark?.index ?? carMatch?.index ?? Math.max(0, restoredQueue.findIndex(song => (
                isLocalPlaybackSong(song) && isLocalPlaybackSong(lastSong)
                    ? song.localRef?.songId === lastSong.localRef?.songId
                    : song.id === lastSong.id
            )));
            const autoResume = playbackRevisionRef.current === initialRevision
                && (bootResume || useCarPlaybackSettingsStore.getState().autoResumeOnLaunch);
            if (isCar && !live && (playBeforeRestore.current || autoResume)) {
                startPlayback(restoredQueue, restoredIndex, bookmark?.seconds ?? 0);
                return;
            }
            commitQueue(restoredQueue, restoredIndex);
            tvSongRef.current = lastSong;
            setTvSong(lastSong);
            const restoreRequestId = requestIdRef.current;
            const isRestoreCurrent = () => (
                mountedRef.current
                && requestIdRef.current === restoreRequestId
                && tvSongRef.current === lastSong
            );
            if (live) {
                // This is an existing session, even when the user paused it via the car controls.
                if (lastSong !== savedSong) void saveToCache('last_song', lastSong).catch(() => undefined);
                const unchanged = playbackRevisionRef.current === initialRevision;
                if (unchanged) wantsPlayback.current = live.playing;
                pendingPosition.current = live.position;
                let saved = -1;
                loadSource('', live.playing, live.position, {
                    songKey: live.songKey,
                    existingRequest: live.request,
                    onWeakNetworkStall: position => {
                        if (!isRestoreCurrent() || !wantsPlayback.current) return false;
                        const provider = getOnlineProviderIdForSong(lastSong);
                        if (!provider) return false;
                        const levels = omni.getAudioQualityLevels(provider);
                        const index = levels.indexOf(omni.resolveAudioQuality(provider, audioQuality));
                        if (index <= 0) return false;
                        startPlayback(queueRef.current, indexRef.current, position, 1, [], levels[index - 1]);
                        return true;
                    },
                    onPosition: seconds => {
                        pendingPosition.current = seconds;
                        if (seconds === saved || (seconds !== 0 && Math.abs(seconds - saved) < 1)) return;
                        saved = seconds;
                        saveCarPosition(live.songKey, restoredIndex, seconds);
                    },
                    onDisconnected: (position, play) => {
                        if (!isRestoreCurrent()) return;
                        if (play && wantsPlayback.current) startPlayback(queueRef.current, indexRef.current, position);
                        else fail();
                    },
                });
                if (!unchanged) {
                    if (playBeforeRestore.current) {
                        wantsPlayback.current = true;
                        void resume();
                    } else if (!wantsPlayback.current) pauseTransport();
                }
                playBeforeRestore.current = false;
            }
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
        }).catch(() => undefined).finally(() => {
            if (mountedRef.current && isCar) setQueueRestored(true);
        });
    }, [audioQuality, commitQueue, currentTime, fail, isCar, loadSource, pauseTransport, resume, startPlayback, userId]);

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

    useEffect(() => {
        currentStatusRef.current = transport.status;
    }, [transport.status]);

    useEffect(() => {
        if (!isCar || !transport.nativeMedia || transport.status !== 'playing' || currentIndex < 0) return;
        const controller = new AbortController();
        const shuffle = playMode === 'shuffle' && !personalFmActive && queue.length > 1;
        const planned = shuffle ? resolvePlannedShuffleNext(queue, currentIndex) : undefined;
        const cached = carPrefetchRef.current;
        void sendCarBackgroundQueue(queue, currentIndex, playMode === 'single' && !personalFmActive,
            personalFmActive, planned, controller.signal, cached?.account === prefetchAccount ? cached : undefined);
        return () => controller.abort();
    }, [isCar, queue, currentIndex, personalFmActive, playMode, prefetchAccount, resolvePlannedShuffleNext,
        transport.nativeMedia, transport.status]);

    useEffect(() => {
        if (!isCar || transport.status !== 'playing' || (playMode !== 'list' && playMode !== 'shuffle') || currentIndex < 0
            || queue.length < 2 || transport.duration <= CAR_PREFETCH_WINDOW_SECONDS) return;
        const nextIndex = playMode === 'shuffle' && personalFmRef.current === null
            ? resolvePlannedShuffleNext(queue, currentIndex)
            : (currentIndex + 1 < queue.length ? currentIndex + 1 : 0);
        if (playMode === 'list' && nextIndex === 0 && personalFmRef.current !== null) return;
        const next = queue[nextIndex];
        if (!isOnlinePlaybackSong(next)) return;
        const nextSongKey = getPlaybackSongKey(next);

        const controller = new AbortController();
        const requestId = requestIdRef.current;
        let requested = false;
        const prefetch = (position: number) => {
            const remaining = transport.duration - position;
            const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
            const cached = carPrefetchRef.current;
            if (requested || currentStatusRef.current !== 'playing' || !navigator.onLine || connection?.saveData
                || remaining > CAR_PREFETCH_WINDOW_SECONDS || remaining <= 0) return;
            if (cached?.songKey === nextSongKey && cached.account === prefetchAccount
                && cached.quality === audioQuality
                && Date.now() - cached.audioUrlFetchedAt < CAR_PREFETCH_MAX_AGE_MS) return;
            requested = true;
            void resolvePrefetchAudioUrl(next, audioQuality, controller.signal).then(audio => {
                if (!audio || controller.signal.aborted || requestIdRef.current !== requestId) return;
                carPrefetchRef.current = {
                    song: next,
                    songKey: nextSongKey,
                    quality: audioQuality,
                    account: prefetchAccount,
                    audio,
                    audioUrlFetchedAt: Date.now(),
                };
                void sendCarBackgroundQueue(queue, currentIndex, false, personalFmRef.current !== null,
                    playMode === 'shuffle' && !personalFmRef.current ? nextIndex : undefined,
                    controller.signal, carPrefetchRef.current);
                if (currentStatusRef.current === 'playing' && !isCarWeakConnection() && !document.hidden) {
                    prebufferCarAudio(audio.audioUrl, controller.signal);
                }
            });
        };
        const unsubscribe = currentTime.on('change', prefetch);
        prefetch(currentTime.get());
        return () => {
            controller.abort();
            unsubscribe();
        };
    }, [audioQuality, currentIndex, currentTime, isCar, playMode, prefetchAccount, queue, resolvePlannedShuffleNext, transport.duration, transport.status]);

    const canEditCarQueue = isCar && !personalFmActive && !recovering
        && currentIndex >= 0 && queue.length > currentIndex + 1
        && (transport.status === 'playing' || transport.status === 'paused');
    const editCarQueue = (edit: CarQueueEdit) => {
        if (!canEditCarQueue || personalFmRef.current !== null || queueRef.current !== queue) return;
        const songs = editUpcomingCarQueue(queue, indexRef.current, edit);
        if (songs === queue) return;
        carPrefetchRef.current = null;
        plannedShuffleNextRef.current = null;
        commitQueue(songs, indexRef.current);
        void saveToCache('last_queue', songs).catch(() => undefined);
    };

    return {
        currentSong: tvSong,
        currentIndex,
        queue,
        lyrics,
        status: transport.status,
        recovering,
        skipSeconds,
        error,
        sourceFailure,
        handleMediaError,
        duration: transport.duration,
        isLyricsLoading,
        queueRestored,
        readPlaybackRevision,
        isCurrentQueue,
        syncExternalCarPlayback,
        visualizerMode,
        backgroundMode,
        playMode,
        playQueue,
        playPersonalFm,
        prefetchPersonalFmBatch,
        playQueueItem,
        editCarQueue,
        canEditCarQueue,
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
