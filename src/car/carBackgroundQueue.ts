import { getLocalSong } from '../services/db';
import { nativeAudioUrlForRef } from '../services/nativeLocalMusic';
import type { SongResult } from '../types';
import { getPlaybackSongKey, isLocalPlaybackSong } from '../utils/appPlaybackGuards';
import { readTvNativePlaybackPlugin } from '../tv/services/tvNativePlayback';
import { readCarNativeSession } from './carNativeAudio';

// Prepare only local references and already prefetched sources. The service never resolves a provider.
let revision = 0;

export const sendCarBackgroundQueue = async (
    songs: SongResult[], index: number, repeat: boolean, fm: boolean, planned: number | undefined,
    signal: AbortSignal, cached?: { songKey: string; audio: { audioUrl: string } },
) => {
    const plugin = readTvNativePlaybackPlugin();
    if (!plugin?.carAudio || !songs[index]) return;
    const version = ++revision;
    const stale = () => signal.aborted || version !== revision;
    const live = await readCarNativeSession();
    if (!live || live.songKey !== getPlaybackSongKey(songs[index]) || stale()) return;
    const wrap = planned === undefined && !fm && songs.length <= 16;
    const rotate = !wrap && !fm && planned === undefined;
    const start = wrap ? 0 : Math.max(0, index - 1);
    const entries = planned !== undefined ? [songs[index], songs[planned]]
        : rotate ? Array.from({ length: 16 }, (_, offset) => songs[(index + songs.length - 1 + offset) % songs.length])
            : songs.slice(start, start + 16);
    const current = planned !== undefined ? 0 : rotate ? 1 : index - start;
    const items = await Promise.all(entries.map(async (song, offset) => {
        const songKey = getPlaybackSongKey(song);
        let url = cached?.songKey === songKey ? cached.audio.audioUrl : undefined;
        if (offset !== current && isLocalPlaybackSong(song)) {
            const local = await getLocalSong(song.localRef.songId).catch(() => null);
            if (local?.nativeAudioRef) url = await nativeAudioUrlForRef(local.nativeAudioRef) ?? undefined;
        }
        return {
            songKey, title: song.name, artist: song.artists.map(artist => artist.name).join(' / '),
            album: song.album.name, duration: song.durationMs, url,
        };
    }));
    if (stale()) return;
    await plugin.carAudio({ action: 'queue', request: live.request, index: current, items, repeat, wrap })
        .catch(() => undefined);
};
