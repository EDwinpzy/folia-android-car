import { getStoredJson, setStoredJson } from '../stores/storagePrimitives';
import type { SongResult } from '../types';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';

// Keep only the current car position, separate from the shared song and queue cache.
const KEY = 'folia_car_playback_position';
type Bookmark = { key: string; index: number; seconds: number };

export const matchCarQueue = (song: SongResult, queue: SongResult[]) => {
    const key = getPlaybackSongKey(song);
    const index = queue.findIndex(item => getPlaybackSongKey(item) === key);
    return index < 0 ? { queue: [song], index: 0 } : { queue, index };
};

export const readCarPosition = (song: SongResult, queue: SongResult[]) => {
    try {
        const saved = getStoredJson<Bookmark | null>(KEY, null);
        if (!saved || !Number.isInteger(saved.index) || saved.index < 0 || !Number.isFinite(saved.seconds) || saved.seconds < 0) return null;
        const item = saved.index < queue.length ? queue[saved.index] : undefined;
        return item && saved.key === getPlaybackSongKey(song) && saved.key === getPlaybackSongKey(item)
            ? saved : null;
    } catch {
        return null;
    }
};

export const saveCarPosition = (key: string, index: number, seconds: number) => {
    try {
        setStoredJson(KEY, { key, index, seconds });
    } catch {
        // Storage can be unavailable in a WebView. Playback must still work.
    }
};

// Bind to one resolved source only. Ignore reset events and wait for the actual duration.
export const trackCarPosition = (audio: HTMLAudioElement, key: string, index: number, getPosition: () => number) => {
    let ready = false;
    let last = getPosition();
    const restore = () => {
        if (ready || audio.readyState < 1) return;
        const start = getPosition();
        if (start > 0 && (!Number.isFinite(audio.duration) || audio.duration <= 0)) return;
        if (start > 0 && start < audio.duration) {
            audio.currentTime = start;
        }
        ready = true;
    };
    const flush = () => {
        if (!ready || !Number.isFinite(audio.currentTime)) return;
        last = audio.ended ? 0 : audio.currentTime;
        saveCarPosition(key, index, last);
    };
    const tick = () => {
        if (Math.abs(audio.currentTime - last) >= 1) flush();
    };
    const events = ['pause', 'seeked', 'ended'];
    audio.addEventListener('loadedmetadata', restore);
    audio.addEventListener('durationchange', restore);
    audio.addEventListener('timeupdate', tick);
    events.forEach(name => audio.addEventListener(name, flush));
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
        audio.removeEventListener('loadedmetadata', restore);
        audio.removeEventListener('durationchange', restore);
        audio.removeEventListener('timeupdate', tick);
        events.forEach(name => audio.removeEventListener(name, flush));
        window.removeEventListener('pagehide', flush);
        document.removeEventListener('visibilitychange', flush);
    };
};
