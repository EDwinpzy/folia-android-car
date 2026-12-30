// src/tv/services/tvPlaybackSource.ts

import { getLocalSong } from '../../services/db';
import { getAudioFromLocalSong } from '../../services/localMusicService';
import {
    applyOnlineAudioSourceMetadata,
    loadOnlineSongAudioSource,
    loadOnlineSongLyrics,
} from '../../services/onlinePlayback';
import { getSongCoverUrl } from '../../services/onlineMusic/songMetadata';
import type { AudioQualityPreference, MediaId } from '../../types/onlineMusic';
import type { LyricData, LocalSong, SongResult } from '../../types';
import { isLocalPlaybackSong } from '../../utils/appPlaybackGuards';
import { resolveLocalSongLyrics } from '../../utils/lyrics/localSongLyrics';
import { useLyricSettingsStore } from '../../stores/useLyricSettingsStore';
import { resolveTvCoverUrl, TV_COVER_SIZE } from './tvCoverUrl';
import type { OnlineFailure } from '../../services/onlineMusic/failure/onlineFailureCase';

export { resolveTvCoverUrl, TV_COVER_SIZE } from './tvCoverUrl';

// src/tv/services/tvPlaybackSource.ts
// TV playback deliberately reuses the phone app's source and lyric resolvers, but keeps the queue
// single-deck: a low-memory projector should not decode two tracks for an automix transition.

export type TvResolvedAudioSource = {
    audioSrc: string;
    blobUrl: string | null;
    song: SongResult;
    localSong: LocalSong | null;
};

export class TvPlaybackSourceError extends Error {
    readonly reason: string;
    readonly failure?: OnlineFailure;

    constructor(reason: string, failure?: OnlineFailure) {
        super(reason);
        this.name = 'TvPlaybackSourceError';
        this.reason = reason;
        this.failure = failure;
    }
}

export const resolveTvSongCoverUrl = (
    song: SongResult | null,
    size: number = TV_COVER_SIZE.card,
): string | null => {
    if (!song) return null;
    const raw = song.album?.coverUrl || getSongCoverUrl(song);
    return resolveTvCoverUrl(raw, size);
};

export const loadTvSongAudio = async (
    song: SongResult,
    audioQuality: AudioQualityPreference,
    isCurrent: () => boolean,
    carAttempt?: number,
    prefetched: Parameters<typeof loadOnlineSongAudioSource>[2] = null,
): Promise<TvResolvedAudioSource> => {
    if (isLocalPlaybackSong(song)) {
        const localSongId = song.localRef?.songId;
        const localSong = localSongId ? await getLocalSong(localSongId) : undefined;
        if (!localSong) throw new TvPlaybackSourceError('local-record-missing');
        const audioSrc = await getAudioFromLocalSong(localSong);
        if (!audioSrc) throw new TvPlaybackSourceError('local-file-unavailable');
        return {
            audioSrc,
            blobUrl: audioSrc.startsWith('blob:') ? audioSrc : null,
            song,
            localSong,
        };
    }

    const result = await loadOnlineSongAudioSource(song, audioQuality, prefetched, {
        // Car recovery owns the retry budget and waits for connectivity.
        retry: carAttempt === undefined ? { isCurrent } : undefined,
        bypassMediaCache: carAttempt !== undefined && carAttempt > 0,
    });
    if (!isCurrent()) throw new DOMException('Playback request superseded', 'AbortError');
    if (result.kind !== 'ok') throw new TvPlaybackSourceError(result.failure.case, result.failure);

    return {
        audioSrc: result.audioSrc,
        blobUrl: result.blobUrl ?? null,
        song: applyOnlineAudioSourceMetadata(song, result.replayGain),
        localSong: null,
    };
};

export const loadTvSongLyrics = async ({
    song,
    localSong,
    userId,
    isCurrent,
    onLyrics,
    onLoadingChange,
}: {
    song: SongResult;
    localSong: LocalSong | null;
    userId: MediaId | null;
    isCurrent: () => boolean;
    onLyrics: (lyrics: LyricData | null) => void;
    onLoadingChange: (loading: boolean) => void;
}): Promise<void> => {
    onLoadingChange(true);
    try {
        if (localSong) {
            const resolved = await resolveLocalSongLyrics(
                localSong,
                useLyricSettingsStore.getState().localLyricsPriority,
            );
            if (isCurrent()) onLyrics(resolved.lyrics);
            return;
        }

        await loadOnlineSongLyrics(song, null, userId, {
            isCurrent,
            onLyrics: lyrics => {
                if (isCurrent()) onLyrics(lyrics);
            },
            onDone: () => undefined,
        });
    } finally {
        if (isCurrent()) onLoadingChange(false);
    }
};
