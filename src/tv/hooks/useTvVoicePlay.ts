import { useEffect, useRef } from 'react';
import { omni } from '../../services/onlineMusic/omni';
import type { SongResult } from '../../types';
import { selectTvVoicePlayQueue } from '../model/tvVoicePlay';

// src/tv/hooks/useTvVoicePlay.ts

type NativeVoicePlayPlugin = {
    addListener: (
        eventName: string,
        listener: (event?: { action?: string }) => void,
    ) => Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
    consumeVoicePlayRequest: () => Promise<{
        query?: string;
        entry?: string;
        action?: string;
    } | undefined>;
};

const getPlugin = (): NativeVoicePlayPlugin | null => {
    if (typeof window === 'undefined') return null;
    const capacitor = (window as unknown as {
        Capacitor?: {
            getPlatform?: () => string;
            Plugins?: { FoliaNative?: NativeVoicePlayPlugin };
        };
    }).Capacitor;
    if (capacitor?.getPlatform?.() !== 'android') return null;
    const plugin = capacitor.Plugins?.FoliaNative;
    return plugin && typeof plugin.addListener === 'function'
        && typeof plugin.consumeVoicePlayRequest === 'function'
        ? plugin
        : null;
};

/**
 * Consumes a voice song request from the Android bridge, searches the active Omni provider and
 * hands the playable results to the TV queue. Native events only wake the consumer; the query is
 * read once through consumeVoicePlayRequest so cold starts and activity recreations cannot replay
 * it. Semantic entries are retried briefly because account, library and radio data can still be
 * loading when a cold voice launch reaches the WebView.
 */
export const useTvVoicePlay = ({
    currentSongKey = null,
    ready = true,
    readRevision,
    onPlayTracks,
    onResume,
    onPlayEntry,
}: {
    currentSongKey?: string | null;
    ready?: boolean;
    readRevision?: () => number;
    onPlayTracks: (songs: SongResult[], startIndex: number) => void;
    onResume: () => void;
    onPlayEntry: (entry: string, query: string | null, canPlay: () => boolean) => Promise<boolean> | boolean;
}): void => {
    const activeSongKeyRef = useRef<string | null>(currentSongKey);
    activeSongKeyRef.current = currentSongKey;
    const onPlayTracksRef = useRef(onPlayTracks);
    onPlayTracksRef.current = onPlayTracks;
    const onResumeRef = useRef(onResume);
    onResumeRef.current = onResume;
    const onPlayEntryRef = useRef(onPlayEntry);
    onPlayEntryRef.current = onPlayEntry;
    useEffect(() => {
        // The Android bridge retains cold-start requests until the saved queue is available.
        if (!ready) return undefined;
        const plugin = getPlugin();
        if (!plugin) return undefined;

        let disposed = false;
        const listeners: { remove: () => Promise<void> | void }[] = [];
        let externalIntent = 0;

        let requestId = 0;

        const consume = async () => {
            const id = ++requestId;
            try {
                const revision = readRevision?.();
                const intent = externalIntent;
                const songKey = activeSongKeyRef.current;
                const request = await plugin.consumeVoicePlayRequest();
                if (disposed || !request || id !== requestId || intent !== externalIntent || revision !== readRevision?.()
                    || songKey !== activeSongKeyRef.current) return;

                const canPlay = () => !disposed && id === requestId
                    && intent === externalIntent && revision === readRevision?.() && songKey === activeSongKeyRef.current;
                if (request.entry) {
                    const deadline = Date.now() + 20_000;
                    while (canPlay()) {
                        const played = await onPlayEntryRef.current(request.entry, request.query ?? null, canPlay);
                        if (played || !canPlay()) return;
                        if (Date.now() >= deadline) {
                            console.warn(`[TV Voice] Entry could not be played: ${request.entry}`);
                            return;
                        }
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                    return;
                }
                if (request.action === 'resume') {
                    onResumeRef.current();
                    return;
                }

                const query = request.query?.trim();
                if (!query) return;
                const page = await omni.searchSongs(query, { limit: 40, offset: 0 });
                if (!canPlay()) return;
                const playable = selectTvVoicePlayQueue(page.items, query);
                if (playable) onPlayTracksRef.current(playable.songs, playable.startIndex);
                else console.warn(`[TV Voice] No playable result (${page.items.length} rows)`);
            } catch (error) {
                if (!disposed && !(error instanceof DOMException && error.name === 'AbortError')) {
                    console.warn('[TV Voice] Request failed', error);
                }
            }
        };

        const listen = (name: string, callback: (event?: { action?: string }) => void) =>
            Promise.resolve(plugin.addListener(name, callback)).then(handle => {
                if (disposed) void handle.remove();
                else listeners.push(handle);
            });

        void Promise.all([
            listen('voicePlayRequest', () => { if (!disposed) void consume(); }),
            listen('mediaAction', event => {
                if (event?.action === 'carTransportIntent' || event?.action === 'carTransportPause'
                    || event?.action === 'carTransportPlay') externalIntent += 1;
            }).catch(() => undefined),
        ]).then(() => { if (!disposed && requestId === 0) void consume(); }).catch(() => undefined);

        return () => {
            disposed = true;
            for (const listener of listeners) void listener.remove();
        };
    }, [ready, readRevision]);
};
