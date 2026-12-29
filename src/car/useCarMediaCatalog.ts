import { useEffect, useMemo, useRef, useState } from 'react';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import type { SongResult } from '../types';
import { getPlaybackSongKey, isLocalPlaybackSong } from '../utils/appPlaybackGuards';
import type { TvLibraryModel } from '../tv/hooks/useTvLibrary';
import { loadTvNativePlaybackPlugin } from '../tv/services/tvNativePlayback';

// Publishes compact library rows and resolves selections against the current car library.
const CATALOG_LIMIT = 100;

const describeSongs = (songs: SongResult[]) => songs.slice(0, CATALOG_LIMIT).map(song => ({
    key: getPlaybackSongKey(song),
    title: song.name || 'Folia',
    artist: getSongArtistLabel(song),
}));

type CatalogGroup = 'liked' | 'recent' | 'local';
type CatalogSnapshot = Partial<Record<CatalogGroup, ReturnType<typeof describeSongs>>>;
type CatalogSelection = { id: number; group: CatalogGroup; key: string };
type PendingSelection = CatalogSelection & { revision: number; deadline: number };
type CatalogPlugin = Awaited<ReturnType<typeof loadTvNativePlaybackPlugin>> & {
    updateCarMediaCatalog?: (payload: { snapshot: CatalogSnapshot }) => Promise<void>;
    consumeCarCatalogSelection?: () => Promise<Partial<CatalogSelection>>;
};

export const useCarMediaCatalog = (
    enabled: boolean,
    library: TvLibraryModel,
    playTracks: (songs: SongResult[], startIndex: number) => void,
    readPlaybackRevision: () => number,
) => {
    const { likedSongs, recentPlayedSongs, localSongs, isLoadingLocal, hasLoadedLocal } = library;
    const publishedRef = useRef('');
    const seenSelectionRef = useRef(0);
    const [pending, setPending] = useState<PendingSelection | null>(null);
    const localByKey = useMemo(
        () => new Map(localSongs.map(song => [getPlaybackSongKey(song), song])),
        [localSongs],
    );
    const recentSongs = useMemo(() => recentPlayedSongs.flatMap(song => {
        if (!isLocalPlaybackSong(song)) return [song];
        const local = localByKey.get(getPlaybackSongKey(song));
        return local ? [local] : [];
    }), [localByKey, recentPlayedSongs]);

    useEffect(() => {
        if (!enabled) return;
        const snapshot: CatalogSnapshot = {
            liked: describeSongs(likedSongs),
            recent: describeSongs(recentSongs),
            ...(isLoadingLocal || !hasLoadedLocal ? {} : { local: describeSongs(localSongs) }),
        };
        const identity = JSON.stringify(snapshot);
        if (publishedRef.current === identity) return;
        let current = true;
        void loadTvNativePlaybackPlugin().then(async bridge => {
            const plugin: CatalogPlugin | null = bridge;
            if (!current || !plugin?.updateCarMediaCatalog) return;
            publishedRef.current = identity;
            try {
                await plugin.updateCarMediaCatalog({ snapshot });
            } catch (error) {
                if (publishedRef.current === identity) publishedRef.current = '';
                console.warn('[Car Media Catalog] Failed to publish library', error);
            }
        });
        return () => { current = false; };
    }, [enabled, hasLoadedLocal, isLoadingLocal, likedSongs, localSongs, recentSongs]);

    useEffect(() => {
        if (!enabled) return;
        let current = true;
        const isCurrent = () => current;
        let handle: { remove: () => Promise<void> } | undefined;
        void loadTvNativePlaybackPlugin().then(async bridge => {
            const plugin: CatalogPlugin | null = bridge;
            if (!isCurrent() || !plugin?.consumeCarCatalogSelection) return;
            const consume = async () => {
                const revision = readPlaybackRevision();
                try {
                    const request = await plugin.consumeCarCatalogSelection?.();
                    const { id, group, key } = request ?? {};
                    if (!current || !id || id <= seenSelectionRef.current) return;
                    seenSelectionRef.current = id;
                    setPending(group && key ? { id, group, key, revision, deadline: Date.now() + 20_000 } : null);
                } catch (error) {
                    console.warn('[Car Media Catalog] Failed to read selection', error);
                }
            };
            const registered = await plugin.addListener('carCatalogSelection', () => { void consume(); });
            if (!isCurrent()) {
                await registered.remove();
                return;
            }
            handle = registered;
            void consume();
        }).catch((error: unknown) => console.warn('[Car Media Catalog] Failed to listen for selections', error));
        return () => {
            current = false;
            if (handle) void handle.remove();
        };
    }, [enabled, readPlaybackRevision]);

    useEffect(() => {
        if (!pending || pending.deadline < Date.now() || pending.revision !== readPlaybackRevision()) return;
        const group = { liked: likedSongs, recent: recentSongs, local: localSongs }[pending.group];
        const song = group.find(candidate => getPlaybackSongKey(candidate) === pending.key);
        if (!song || (isLoadingLocal && isLocalPlaybackSong(song))) return;
        setPending(null);
        playTracks([song], 0);
    }, [isLoadingLocal, likedSongs, localSongs, pending, playTracks, readPlaybackRevision, recentSongs]);
};
