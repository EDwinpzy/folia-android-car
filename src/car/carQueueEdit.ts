import type { SongResult } from '../types';

// Edit upcoming tracks without changing the position or index of the active audio source.
export type CarQueueEdit = { type: 'clear' } | { type: 'next' | 'up' | 'down' | 'remove'; index: number };

export const editUpcomingCarQueue = (
    songs: SongResult[],
    currentIndex: number,
    edit: CarQueueEdit,
): SongResult[] => {
    const first = currentIndex + 1;
    if (currentIndex < 0 || first >= songs.length) return songs;
    if (edit.type === 'clear') return songs.slice(0, first);
    if (!Number.isInteger(edit.index) || edit.index < first || edit.index >= songs.length) return songs;
    const target = edit.type === 'next' ? first : edit.index + (edit.type === 'up' ? -1 : 1);
    if (edit.type !== 'remove' && (target < first || target >= songs.length || target === edit.index)) return songs;
    const next = songs.slice();
    const song = next[edit.index];
    next.splice(edit.index, 1);
    if (edit.type !== 'remove') next.splice(target, 0, song);
    return next;
};
