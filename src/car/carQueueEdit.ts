import type { SongResult } from '../types';

// Edit upcoming tracks without changing the position or index of the active audio source.
export type CarQueueEdit =
    | { type: 'clear' }
    | { type: 'next' | 'up' | 'down' | 'remove'; index: number }
    | { type: 'move'; from: number; to: number };

export const editUpcomingCarQueue = (
    songs: SongResult[],
    currentIndex: number,
    edit: CarQueueEdit,
): SongResult[] => {
    const first = currentIndex + 1;
    if (currentIndex < 0 || first >= songs.length) return songs;
    if (edit.type === 'clear') return songs.slice(0, first);
    if (edit.type === 'move') {
        if (
            !Number.isInteger(edit.from)
            || !Number.isInteger(edit.to)
            || edit.from < first
            || edit.from >= songs.length
            || edit.to < first
            || edit.to >= songs.length
            || edit.from === edit.to
        ) {
            return songs;
        }
        const next = songs.slice();
        const [song] = next.splice(edit.from, 1);
        next.splice(edit.to, 0, song);
        return next;
    }
    if (!Number.isInteger(edit.index) || edit.index < first || edit.index >= songs.length) return songs;
    const target = edit.type === 'next' ? first : edit.index + (edit.type === 'up' ? -1 : 1);
    if (edit.type !== 'remove' && (target < first || target >= songs.length || target === edit.index)) return songs;
    const next = songs.slice();
    const song = next[edit.index];
    next.splice(edit.index, 1);
    if (edit.type !== 'remove') next.splice(target, 0, song);
    return next;
};

export const formatCarQueueDuration = (songs: readonly SongResult[]): string => {
    let totalMs = 0;
    for (const song of songs) {
        const durationMs = song.durationMs;
        if (Number.isFinite(durationMs) && durationMs > 0) totalMs += durationMs;
    }
    const totalSeconds = Math.floor(totalMs / 1000);
    if (totalSeconds <= 0) return '';
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

export const filterCarQueueIndices = (
    songs: readonly SongResult[],
    query: string,
    getArtist: (song: SongResult) => string,
): number[] => {
    const needle = query.trim().toLowerCase();
    if (!needle) return songs.map((_, index) => index);
    const matches: number[] = [];
    for (let index = 0; index < songs.length; index += 1) {
        const song = songs[index];
        const albumName = typeof song.album.name === 'string' ? song.album.name : '';
        const haystack = `${song.name} ${getArtist(song)} ${albumName}`.toLowerCase();
        if (haystack.includes(needle)) matches.push(index);
    }
    return matches;
};
