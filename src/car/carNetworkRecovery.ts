import type { SongResult } from '../types';
import { isOnlinePlaybackSong } from '../utils/appPlaybackGuards';

export const isCarWeakConnection = (): boolean => {
    const connection = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
    return connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g'
        || connection?.effectiveType === '3g';
};

// Scope network recovery to one online track. A replacement source inherits the retry count.
export const watchCarNetwork = (
    audio: HTMLAudioElement,
    song: SongResult,
    attempt: number,
    retry: (attempt: number) => void,
    onWaiting?: (waiting: boolean) => void,
) => {
    if (!isOnlinePlaybackSong(song)) return null;
    let timer: number | undefined;
    let waiting = false;
    let failed = false;
    let paused = false;
    let disposed = false;
    let count = attempt;
    let stableFrom: number | undefined;
    const cancel = () => {
        window.clearTimeout(timer);
        timer = undefined;
        if (waiting) onWaiting?.(false);
        waiting = false;
    };
    const reconnect = () => {
        if (!waiting || paused || disposed || !navigator.onLine) return;
        if (!failed && (audio.paused || audio.readyState >= 3)) {
            cancel();
            return;
        }
        cancel();
        retry(count + 1);
    };
    const schedule = (failure: boolean) => {
        stableFrom = undefined;
        if (disposed || paused || count >= 3) return;
        if (waiting && (!failure || failed)) return;
        cancel();
        failed = failure;
        waiting = true;
        onWaiting?.(true);
        if (navigator.onLine) {
            // Let slow links refill the existing buffer before replacing the source.
            const stallGraceMs = isCarWeakConnection() ? 12000 : 8000;
            timer = window.setTimeout(reconnect, failure ? 800 * (2 ** count) : stallGraceMs);
        }
    };
    const stalled = () => {
        if (!audio.paused && !audio.ended && audio.readyState < 3) schedule(false);
    };
    const error = () => {
        if (audio.error?.code === 2 || audio.error?.code === 4) schedule(true);
    };
    const progress = () => {
        if (audio.paused || audio.ended || audio.readyState < 3 || audio.error) return;
        cancel();
        stableFrom ??= performance.now();
        if (performance.now() - stableFrom >= 15000) count = 0;
    };
    const playing = () => {
        paused = false;
        progress();
    };
    const pause = () => {
        paused = true;
        stableFrom = undefined;
        cancel();
    };
    const mediaPaused = () => {
        if (audio.paused && !audio.error && audio.readyState > 0) pause();
    };
    const events = { waiting: stalled, stalled, error, playing, timeupdate: progress, ended: pause, pause: mediaPaused };
    for (const [name, handler] of Object.entries(events)) audio.addEventListener(name, handler);
    window.addEventListener('online', reconnect);
    return {
        pause,
        resume: () => { paused = false; },
        exhausted: () => count >= 3,
        sourceFailed: () => schedule(true),
        dispose: () => {
            disposed = true;
            cancel();
            for (const [name, handler] of Object.entries(events)) audio.removeEventListener(name, handler);
            window.removeEventListener('online', reconnect);
        },
    };
};
