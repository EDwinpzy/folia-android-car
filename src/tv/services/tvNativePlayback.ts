// src/tv/services/tvNativePlayback.ts

import { getSongAlbumLabel, getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import type { LyricData, SongResult } from '../../types';
import { buildWidgetLyricLines, type WidgetLyricLine } from '../../utils/lyrics/widgetLyricLines';
import { getPlaybackSongKey } from '../../utils/appPlaybackGuards';
import type { TvPlaybackStatus } from '../model/tvTypes';
import { resolveTvSongCoverUrl } from './tvPlaybackSource';

export type TvNativePlaybackAction =
    | 'play'
    | 'pause'
    | 'toggle'
    | 'next'
    | 'previous'
    | 'stop'
    | 'seek'
    | 'toggleLike';

export type TvNativePlaybackCommand = TvNativePlaybackAction | 'skipPrevious';

export type TvNativePlaybackLaunchTarget = 'tv' | 'car';

export type TvNativePlaybackQueueItem = {
    index: number;
    title: string;
    artist: string;
    album: string;
    coverUrl: string;
    songKey: string;
    duration: number;
};

export type TvNativePlaybackPayload = {
    title: string;
    artist: string;
    album: string;
    coverUrl: string;
    songKey: string;
    playing: boolean;
    liked: boolean;
    canLike: boolean;
    position: number;
    duration: number;
    launchTarget: TvNativePlaybackLaunchTarget;
    queue: TvNativePlaybackQueueItem[];
    lyricLines: WidgetLyricLine[];
    requestNotificationPermission: false;
};

export type TvNativePlaybackPlugin = {
    carAudio?: (command: {
        action: string;
        request: string;
        url?: string;
        songKey?: string;
        play?: boolean;
        position?: number;
        items?: (Omit<TvNativePlaybackQueueItem, 'coverUrl' | 'index'> & { url?: string })[];
        index?: number;
        repeat?: boolean;
        wrap?: boolean;
    }) => Promise<{
        accepted: boolean;
        request?: string;
        songKey?: string;
        restoring?: boolean;
        title?: string;
        artist?: string;
        album?: string;
        state?: 'loading' | 'playing' | 'paused' | 'ended' | 'error';
        playWhenReady?: boolean;
        position?: number;
        duration?: number;
        pcm?: string;
    }>;
    updatePlaybackState: (payload: TvNativePlaybackPayload) => Promise<unknown>;
    clearPlaybackState: () => Promise<unknown>;
    consumeQueuePlayRequest?: () => Promise<{ index?: number; songKey?: string } | undefined>;
    consumeWidgetMediaActions?: () => Promise<{ actions?: string[] } | undefined>;
    consumeOpenPlayerRequest?: () => Promise<{ open?: boolean } | undefined>;
    moveTaskToBack?: () => Promise<unknown>;
    exitApp?: () => Promise<unknown>;
    addListener: (
        eventName: string,
        listener: (event: { action?: string; position?: number; request?: string }) => void,
    ) => Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
    recordRuntimeDiagnostic?: (payload: {
        source: string;
        thread: string;
        type: string;
        message: string;
        stack: string;
    }) => Promise<unknown>;
};

type NativeTvPluginHost = {
    getPlatform?: () => string;
    Plugins?: { FoliaNative?: TvNativePlaybackPlugin };
};

const BRIDGE_RETRY_DELAY_MS = 150;
const BRIDGE_RETRY_COUNT = 8;
const NATIVE_QUEUE_LIMIT = 300;

type CachedNativeQueueWindow = {
    start: number;
    end: number;
    items: TvNativePlaybackQueueItem[];
};

const nativeQueueWindowCache = new WeakMap<SongResult[], CachedNativeQueueWindow>();

const resolveNativeQueueWindow = (
    queue: SongResult[] | undefined,
    currentIndex?: number,
): TvNativePlaybackQueueItem[] => {
    if (!queue || queue.length === 0) return [];
    let start = 0;
    let end = Math.min(queue.length, NATIVE_QUEUE_LIMIT);
    if (queue.length > NATIVE_QUEUE_LIMIT && typeof currentIndex === 'number' && currentIndex >= 0) {
        const half = Math.floor(NATIVE_QUEUE_LIMIT / 2);
        start = Math.max(0, Math.min(queue.length - NATIVE_QUEUE_LIMIT, currentIndex - half));
        end = start + NATIVE_QUEUE_LIMIT;
    }
    const cached = nativeQueueWindowCache.get(queue);
    if (cached && cached.start === start && cached.end === end) {
        return cached.items;
    }
    const items = queue.slice(start, end).map((queueSong, offset) => ({
        index: start + offset,
        title: queueSong.name || 'Folia',
        artist: getSongArtistLabel(queueSong),
        album: getSongAlbumLabel(queueSong),
        coverUrl: resolveTvSongCoverUrl(queueSong) ?? '',
        songKey: getPlaybackSongKey(queueSong),
        duration: Math.max(0, Math.round(queueSong.durationMs ?? 0)),
    }));
    nativeQueueWindowCache.set(queue, { start, end, items });
    return items;
};

const wait = (milliseconds: number): Promise<void> => (
    new Promise(resolve => window.setTimeout(resolve, milliseconds))
);

export const readTvNativePlaybackPlugin = (): TvNativePlaybackPlugin | null => {
    if (typeof window === 'undefined') return null;
    const capacitor = (window as unknown as { Capacitor?: NativeTvPluginHost }).Capacitor;
    if (!capacitor || capacitor.getPlatform?.() !== 'android') return null;
    const plugin = capacitor.Plugins?.FoliaNative;
    if (
        !plugin
        || typeof plugin.updatePlaybackState !== 'function'
        || typeof plugin.clearPlaybackState !== 'function'
        || typeof plugin.addListener !== 'function'
    ) {
        return null;
    }
    return plugin;
};

let pluginRequest: Promise<TvNativePlaybackPlugin | null> | null = null;

/** Resolves the Capacitor bridge after the WebView has injected it. */
export const loadTvNativePlaybackPlugin = (): Promise<TvNativePlaybackPlugin | null> => {
    if (pluginRequest) return pluginRequest;
    if (typeof window === 'undefined') return Promise.resolve(null);

    pluginRequest = (async () => {
        for (let attempt = 0; attempt < BRIDGE_RETRY_COUNT; attempt += 1) {
            const plugin = readTvNativePlaybackPlugin();
            if (plugin) return plugin;

            const capacitor = (window as unknown as { Capacitor?: NativeTvPluginHost }).Capacitor;
            if (capacitor?.getPlatform && capacitor.getPlatform() !== 'android') return null;
            await wait(BRIDGE_RETRY_DELAY_MS);
        }
        return null;
    })();
    return pluginRequest;
};

export const buildTvNativePlaybackPayload = ({
    song,
    queue,
    currentIndex,
    status,
    positionSeconds,
    durationSeconds,
    launchTarget = 'tv',
    lyrics = null,
    liked = false,
    canLike = false,
}: {
    song: SongResult | null;
    queue?: SongResult[];
    currentIndex?: number;
    status: TvPlaybackStatus;
    positionSeconds: number;
    durationSeconds: number;
    launchTarget?: TvNativePlaybackLaunchTarget;
    lyrics?: LyricData | null;
    liked?: boolean;
    canLike?: boolean;
}): TvNativePlaybackPayload | null => {
    if (!song) return null;
    const duration = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0;
    const position = Number.isFinite(positionSeconds) ? Math.max(0, positionSeconds) : 0;
    return {
        title: song.name || 'Folia',
        artist: getSongArtistLabel(song),
        album: getSongAlbumLabel(song),
        coverUrl: resolveTvSongCoverUrl(song) ?? '',
        songKey: getPlaybackSongKey(song),
        playing: status === 'playing',
        liked: Boolean(liked),
        canLike: Boolean(canLike),
        position: Math.round(position * 1000),
        duration: Math.round(duration * 1000),
        launchTarget,
        queue: resolveNativeQueueWindow(queue, currentIndex),
        lyricLines: buildWidgetLyricLines(lyrics),
        requestNotificationPermission: false,
    };
};

/** Identical snapshots must not restart the foreground service. */
export const buildTvNativePlaybackIdentity = (payload: TvNativePlaybackPayload): string => (
    JSON.stringify([
        payload.title,
        payload.artist,
        payload.album,
        payload.coverUrl,
        payload.songKey,
        payload.playing,
        payload.liked,
        payload.canLike,
        payload.position,
        payload.duration,
        payload.launchTarget,
        payload.queue,
        payload.lyricLines,
    ])
);

export const resolveTvNativeMediaAction = (
    action: string | undefined,
): TvNativePlaybackAction | null => {
    if (
        action === 'play'
        || action === 'pause'
        || action === 'toggle'
        || action === 'next'
        || action === 'previous'
        || action === 'stop'
        || action === 'seek'
        || action === 'toggleLike'
    ) {
        return action;
    }
    return null;
};

/**
 * Car media keys always jump to the previous track, while the TV remote retains the
 * three-second restart-current-track convention.
 */
export const resolveTvNativeMediaActionForTarget = (
    action: string | undefined,
    launchTarget: TvNativePlaybackLaunchTarget,
): TvNativePlaybackCommand | null => {
    const resolved = resolveTvNativeMediaAction(action);
    return resolved === 'previous' && launchTarget === 'car' ? 'skipPrevious' : resolved;
};
