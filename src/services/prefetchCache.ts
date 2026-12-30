import type { LyricData, LyricProviderSource, ReplayGainInfo, SongResult } from '../types';
import type { MediaId } from '../types/onlineMusic';
import { getSongResourceCacheKey } from './onlineMusic/resourceKeys';

// In-memory prefetch cache shared by playback and prefetch services without pulling desktop playback stores.

export const PREFETCH_URL_TTL_MS = 1200 * 1000; // 1200 seconds = 20 minutes

export interface PrefetchedSongData {
    songKey: string;
    songId: MediaId;
    audioUrl: string | null;
    audioUrlFetchedAt: number;
    audioUrlQuality: string | null; // Track which quality the URL was fetched for
    replayGain?: ReplayGainInfo;
    lyrics: LyricData | null;
    lyricRaw: {
        mainLrc: string | null;
        yrcLrc: string | null;
        transLrc: string | null;
        isPureMusic: boolean;
    } | null;
    lyricPreferenceSource: LyricProviderSource | null;
    coverUrl: string | null;
}

// In-memory prefetch cache (not persisted to IndexedDB to avoid stale URLs)
export const prefetchCache = new Map<string, PrefetchedSongData>();

export const getPrefetchSongKey = (song: SongResult): string => getSongResourceCacheKey('audio', song);

export const touchPrefetchCacheEntry = (songKey: string, data: PrefetchedSongData): PrefetchedSongData => {
    prefetchCache.delete(songKey);
    prefetchCache.set(songKey, data);
    return data;
};

/**
 * Check if a prefetched URL is still valid (not expired)
 */
export const isUrlValid = (fetchedAt: number): boolean => {
    return Date.now() - fetchedAt < PREFETCH_URL_TTL_MS;
};

export const updatePrefetchedAudioUrl = (
    song: SongResult,
    audioUrl: string,
    audioQuality: string,
    replayGain?: ReplayGainInfo,
): void => {
    const songKey = getPrefetchSongKey(song);
    const existing = prefetchCache.get(songKey);

    const nextData: PrefetchedSongData = {
        songKey,
        songId: song.id,
        audioUrl,
        audioUrlFetchedAt: Date.now(),
        audioUrlQuality: audioQuality,
        replayGain: replayGain
            ? { ...song.replayGain, ...existing?.replayGain, ...replayGain }
            : existing?.replayGain ?? song.replayGain,
        lyrics: existing?.lyrics || null,
        lyricRaw: existing?.lyricRaw || null,
        lyricPreferenceSource: existing?.lyricPreferenceSource || null,
        coverUrl: existing?.coverUrl || null,
    };

    touchPrefetchCacheEntry(songKey, nextData);
};
