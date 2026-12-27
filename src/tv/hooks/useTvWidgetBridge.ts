// src/tv/hooks/useTvWidgetBridge.ts

import { useEffect, useRef } from 'react';
import type { TvPlayerModel } from '../model/tvTypes';
import {
    loadTvNativePlaybackPlugin,
    resolveTvNativeMediaActionForTarget,
    type TvNativePlaybackLaunchTarget,
    type TvNativePlaybackPlugin,
} from '../services/tvNativePlayback';

// Bridges Android home-widget transport taps and open-player intents to the TV/car playback model.
const COLD_QUEUE_WAIT_LIMIT_MS = 15_000;
const COLD_QUEUE_POLL_MS = 300;

const wait = (ms: number): Promise<void> => new Promise(resolve => window.setTimeout(resolve, ms));

/** Dispatches home-widget transport buttons through the TV player's own queue controls. */
export const useTvWidgetMediaActions = (
    player: TvPlayerModel,
    plugin: TvNativePlaybackPlugin | null,
    launchTarget: TvNativePlaybackLaunchTarget,
): void => {
    const contextRef = useRef({ player, launchTarget });
    contextRef.current = { player, launchTarget };

    useEffect(() => {
        const consumeWidgetMediaActions = plugin?.consumeWidgetMediaActions?.bind(plugin);
        if (!plugin || !consumeWidgetMediaActions) return undefined;
        const state = { disposed: false, draining: false, requested: false };
        let listenerHandle: { remove: () => Promise<void> } | { remove: () => void } | null = null;

        const dispatch = (action: string) => {
            const currentPlayer = contextRef.current.player;
            const resolved = resolveTvNativeMediaActionForTarget(action, contextRef.current.launchTarget);
            if (resolved === 'play') currentPlayer.resumeCurrent();
            else if (resolved === 'pause') currentPlayer.pause();
            else if (resolved === 'toggle') currentPlayer.togglePlayback();
            else if (resolved === 'next') currentPlayer.next();
            else if (resolved === 'previous') currentPlayer.previous();
            else if (resolved === 'skipPrevious') currentPlayer.skipPrevious();
            else if (resolved === 'stop') currentPlayer.pause();
        };

        const drain = async () => {
            if (state.disposed) return;
            if (state.draining) {
                state.requested = true;
                return;
            }
            state.draining = true;
            try {
                const deadline = Date.now() + COLD_QUEUE_WAIT_LIMIT_MS;
                let waitedForQueue = false;
                for (;;) {
                    state.requested = false;
                    const response = await consumeWidgetMediaActions();
                    if (state.disposed) return;
                    const actions = (response?.actions ?? []).filter(
                        (action): action is string => typeof action === 'string',
                    );
                    if (actions.length === 0) {
                        if (!state.requested) return;
                        continue;
                    }
                    if (!waitedForQueue) {
                        waitedForQueue = true;
                        while (
                            !state.disposed
                            && contextRef.current.player.queue.length === 0
                            && Date.now() < deadline
                        ) {
                            await wait(COLD_QUEUE_POLL_MS);
                        }
                        if (state.disposed) return;
                    }
                    for (const action of actions) dispatch(action);
                }
            } catch (error) {
                console.warn('[TV Widget] Failed to consume widget media actions', error);
            } finally {
                state.draining = false;
                if (state.requested && !state.disposed) {
                    state.requested = false;
                    void drain();
                }
            }
        };

        const registered = plugin.addListener('widgetMediaAction', () => {
            if (!state.disposed) void drain();
        });
        Promise.resolve(registered)
            .then(handle => {
                if (state.disposed) {
                    void handle.remove();
                    return;
                }
                listenerHandle = handle;
                void drain();
            })
            .catch(() => undefined);

        return () => {
            state.disposed = true;
            if (listenerHandle) void listenerHandle.remove();
        };
    }, [plugin]);
};

/** Opens the player page once when the host Activity was launched from a widget body tap. */
export const useTvWidgetOpenPlayer = (openPlayer: () => void): void => {
    const openPlayerRef = useRef(openPlayer);
    openPlayerRef.current = openPlayer;

    useEffect(() => {
        let disposed = false;
        let listenerHandle: { remove: () => Promise<void> } | { remove: () => void } | null = null;

        void loadTvNativePlaybackPlugin().then(plugin => {
            if (disposed || !plugin) return;
            const consumeOpenPlayerRequest = plugin.consumeOpenPlayerRequest?.bind(plugin);
            if (!consumeOpenPlayerRequest) return;

            const drain = async () => {
                try {
                    const response = await consumeOpenPlayerRequest();
                    if (!disposed && response?.open) openPlayerRef.current();
                } catch {
                    // Missing open-player bridge never blocks normal navigation.
                }
            };

            Promise.resolve(plugin.addListener('openPlayerRequest', () => {
                if (!disposed) void drain();
            }))
                .then(handle => {
                    if (disposed) {
                        void handle.remove();
                        return;
                    }
                    listenerHandle = handle;
                    void drain();
                })
                .catch(() => undefined);
        });

        return () => {
            disposed = true;
            if (listenerHandle) void listenerHandle.remove();
        };
    }, []);
};
