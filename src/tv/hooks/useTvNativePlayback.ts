// src/tv/hooks/useTvNativePlayback.ts

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TvPlayerModel } from '../model/tvTypes';
import type { TvSongLikeModel } from './useTvSongLike';
import { useTvWidgetMediaActions } from './useTvWidgetBridge';
import {
    buildTvNativePlaybackIdentity,
    buildTvNativePlaybackPayload,
    loadTvNativePlaybackPlugin,
    resolveTvNativeMediaActionForTarget,
    type TvNativePlaybackPlugin,
} from '../services/tvNativePlayback';

export type TvNativePlaybackController = {
    available: boolean;
    canBackground: boolean;
    canExit: boolean;
    moveToBackground: () => Promise<boolean>;
    exitApp: () => Promise<boolean>;
};

/**
 * Keeps Android's MediaSession and foreground service in sync with TV's own queue.
 *
 * The phone bridge reads a different Zustand store, so TV needs a separate snapshot source.
 * Position is only pushed on real state changes (play/pause/seek/track), which avoids restarting
 * a foreground service from the background every second on Android 12+.
 */
export const useTvNativePlayback = (
    player: TvPlayerModel,
    launchTarget: 'tv' | 'car' = 'tv',
    songLike?: TvSongLikeModel,
): TvNativePlaybackController => {
    const [plugin, setPlugin] = useState<TvNativePlaybackPlugin | null>(null);
    const [foregroundRevision, setForegroundRevision] = useState(0);
    const lastIdentityRef = useRef('');
    const actionLockRef = useRef<'background' | 'exit' | null>(null);
    const exitRequestedRef = useRef(false);
    const songLikeRef = useRef(songLike);
    songLikeRef.current = songLike;

    const {
        audioRef,
        currentSong,
        currentIndex,
        lyrics,
        queue,
        status,
        duration,
        positionRevision,
        currentTime,
        playQueueItem,
        resumeCurrent,
        pause,
        togglePlayback,
        next,
        previous,
        skipPrevious,
        seekTo,
        syncExternalCarPlayback,
    } = player;

    useEffect(() => {
        let disposed = false;
        void loadTvNativePlaybackPlugin().then(resolved => {
            if (!disposed) setPlugin(resolved);
        });
        return () => {
            disposed = true;
        };
    }, []);

    useEffect(() => {
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') {
                setForegroundRevision(revision => revision + 1);
            }
        };
        document.addEventListener('visibilitychange', handleVisibility);
        return () => document.removeEventListener('visibilitychange', handleVisibility);
    }, []);

    useEffect(() => {
        if (!plugin || exitRequestedRef.current) return;
        const audioPosition = launchTarget === 'car' && !audioRef.current?.readyState
            ? undefined : audioRef.current?.currentTime;
        const positionSeconds = typeof audioPosition === 'number' && Number.isFinite(audioPosition)
            ? audioPosition
            : currentTime.get();
        const payload = buildTvNativePlaybackPayload({
            song: currentSong,
            queue,
            currentIndex,
            status,
            positionSeconds,
            durationSeconds: duration,
            launchTarget: launchTarget === 'car' ? 'car' : 'tv',
            lyrics,
            liked: songLike?.isLiked ?? false,
            canLike: Boolean(songLike && !songLike.disabled),
        });

        if (!payload) {
            if (lastIdentityRef.current) {
                lastIdentityRef.current = '';
                void plugin.clearPlaybackState().catch(() => undefined);
            }
            return;
        }

        const identity = buildTvNativePlaybackIdentity(payload);
        if (identity === lastIdentityRef.current) return;
        lastIdentityRef.current = identity;
        void plugin.updatePlaybackState(payload).catch(() => {
            if (lastIdentityRef.current === identity) lastIdentityRef.current = '';
        });
    }, [
        audioRef,
        currentIndex,
        currentSong,
        currentTime,
        duration,
        foregroundRevision,
        launchTarget,
        lyrics,
        plugin,
        positionRevision,
        queue,
        songLike?.disabled,
        songLike?.isLiked,
        status,
    ]);

    useEffect(() => {
        if (!plugin) return undefined;
        let disposed = false;
        let listenerHandle: { remove: () => Promise<void> } | { remove: () => void } | null = null;
        const registered = plugin.addListener('mediaAction', ({ action, position }) => {
            if (disposed) return;
            if (launchTarget === 'car' && (action === 'carTransportPlay' || action === 'carTransportPause')) {
                syncExternalCarPlayback(action === 'carTransportPlay');
                return;
            }
            const resolved = resolveTvNativeMediaActionForTarget(action, launchTarget);
            if (resolved === 'play') resumeCurrent();
            else if (resolved === 'pause') pause();
            else if (resolved === 'toggle') togglePlayback();
            else if (resolved === 'next') next();
            else if (resolved === 'previous') previous();
            else if (resolved === 'skipPrevious') skipPrevious();
            else if (resolved === 'stop') pause();
            else if (resolved === 'seek' && typeof position === 'number') {
                seekTo(position / 1000);
            } else if (resolved === 'toggleLike') {
                const currentLike = songLikeRef.current;
                if (currentLike && !currentLike.disabled) currentLike.toggle();
            }
        });

        Promise.resolve(registered)
            .then(handle => {
                if (disposed) {
                    void handle.remove();
                    return;
                }
                listenerHandle = handle;
            })
            .catch(() => undefined);

        return () => {
            disposed = true;
            if (listenerHandle) void listenerHandle.remove();
        };
    }, [
        launchTarget,
        next,
        pause,
        plugin,
        previous,
        resumeCurrent,
        seekTo,
        skipPrevious,
        togglePlayback,
        syncExternalCarPlayback,
    ]);

    useEffect(() => {
        if (!plugin?.consumeQueuePlayRequest) return undefined;
        let disposed = false;
        let listenerHandle: { remove: () => Promise<void> } | { remove: () => void } | null = null;
        let consuming = false;

        const consume = async () => {
            if (disposed || consuming || queue.length === 0) return;
            consuming = true;
            try {
                const request = await plugin.consumeQueuePlayRequest?.();
                const index = request?.index;
                const songKey = request?.songKey;
                if (
                    !disposed
                    && typeof index === 'number'
                    && Number.isInteger(index)
                    && index >= 0
                    && index < queue.length
                    && typeof songKey === 'string'
                    && songKey.length > 0
                ) {
                    playQueueItem(index, songKey);
                }
            } catch {
                // A stale browser selection is harmless; the user can choose again.
            } finally {
                consuming = false;
            }
        };

        const registered = plugin.addListener('mediaPlayRequest', () => {
            if (!disposed) void consume();
        });
        Promise.resolve(registered)
            .then(handle => {
                if (disposed) {
                    void handle.remove();
                    return;
                }
                listenerHandle = handle;
                void consume();
            })
            .catch(() => undefined);

        return () => {
            disposed = true;
            if (listenerHandle) void listenerHandle.remove();
        };
    }, [playQueueItem, plugin, queue]);

    const moveToBackground = useCallback(async (): Promise<boolean> => {
        if (!plugin?.moveTaskToBack || actionLockRef.current) return false;
        actionLockRef.current = 'background';
        try {
            await plugin.moveTaskToBack();
            return true;
        } catch {
            return false;
        } finally {
            actionLockRef.current = null;
        }
    }, [plugin]);

    const exitApp = useCallback(async (): Promise<boolean> => {
        if (actionLockRef.current) return false;
        actionLockRef.current = 'exit';
        exitRequestedRef.current = true;
        pause();
        try {
            await plugin?.clearPlaybackState().catch(() => undefined);
        } finally {
            actionLockRef.current = null;
        }
        if (!plugin?.exitApp) return false;
        try {
            await plugin.exitApp();
            return true;
        } catch {
            return false;
        }
    }, [pause, plugin]);

    useTvWidgetMediaActions(player, plugin, launchTarget);

    return {
        available: Boolean(plugin),
        canBackground: Boolean(plugin?.moveTaskToBack),
        canExit: Boolean(plugin?.exitApp),
        moveToBackground,
        exitApp,
    };
};
