import { getLocalSong } from '../services/db';
import { createLocalPlaylist } from '../services/localPlaylistService';
import { omni } from '../services/onlineMusic/omni';
import type { LocalSong, SongResult } from '../types';
import { getOnlineProviderIdForSong, isLocalPlaybackSong } from '../utils/appPlaybackGuards';

// Saves the active car playback queue as either an online provider playlist or a local playlist.

export const canSaveCarQueueAsPlaylist = (songs: readonly SongResult[]): boolean => {
    if (songs.length === 0) return false;
    return songs.some(song => omni.canCreatePlaylistForSong(song) || isLocalPlaybackSong(song));
};

export const saveCarQueueAsPlaylist = async (
    songs: readonly SongResult[],
    rawName: string,
): Promise<{ kind: 'online' | 'local'; count: number }> => {
    const name = rawName.trim();
    if (!name || songs.length === 0) {
        throw new Error('empty-playlist-name');
    }
    const firstOnline = songs.find(song => omni.canCreatePlaylistForSong(song));
    if (firstOnline) {
        const providerId = getOnlineProviderIdForSong(firstOnline);
        const matching = songs.filter(song => getOnlineProviderIdForSong(song) === providerId);
        await omni.createPlaylistWithSongs(matching, name);
        return { kind: 'online', count: matching.length };
    }
    const localIds = songs
        .filter(isLocalPlaybackSong)
        .map(song => song.localRef?.songId)
        .filter((id): id is string => Boolean(id));
    const loaded = await Promise.all(localIds.map(id => getLocalSong(id)));
    const localSongs = loaded.filter((song): song is LocalSong => Boolean(song));
    if (localSongs.length === 0) {
        throw new Error('playlist-save-unsupported');
    }
    await createLocalPlaylist(name, localSongs);
    return { kind: 'local', count: localSongs.length };
};
