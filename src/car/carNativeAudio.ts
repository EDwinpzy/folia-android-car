import { readTvNativePlaybackPlugin } from '../tv/services/tvNativePlayback';
import { isCarWeakConnection } from './carNetworkRecovery';

// The service accepts local files and online streams registered with its loopback audio server.
export type CarNativeAudioOptions = {
    songKey: string;
    onPosition: (seconds: number) => void;
    onWeakNetworkStall?: (seconds: number) => boolean;
};
type Snapshot = {
    accepted: boolean;
    state?: 'loading' | 'playing' | 'paused' | 'ended' | 'error';
    position?: number;
    duration?: number;
    playWhenReady?: boolean;
};
type Action = 'load' | 'release' | 'pause' | 'play' | 'seek' | 'state' | 'spectrum';

let sequence = 0;
let spectrumReader: (() => Promise<string | undefined>) | undefined;

export const hasCarNativeSpectrumSource = () => spectrumReader !== undefined;
export const readCarNativeSpectrum = () => spectrumReader?.();

export const prebufferCarAudio = (url: string, signal: AbortSignal): void => {
    if (signal.aborted || !/^http:\/\/127\.0\.0\.1:\d+\/remote-audio\//.test(url)) return;
    const plugin = readTvNativePlaybackPlugin();
    if (!plugin?.carAudio) return;
    const invoke = plugin.carAudio.bind(plugin);
    const request = `preload-${Date.now()}-${++sequence}`;
    const cancel = () => { void invoke({ action: 'cancelPreload', request }).catch(() => undefined); };
    signal.addEventListener('abort', cancel, { once: true });
    void invoke({ action: 'preload', request, url }).then(result => {
        if (!result.accepted) signal.removeEventListener('abort', cancel);
        else if (signal.aborted) cancel();
    }).catch(() => signal.removeEventListener('abort', cancel));
};

export const openCarNativeAudio = (
    url: string,
    songKey: string,
    play: boolean,
    position: number,
    onState: (snapshot: Snapshot) => void,
    fallback: (position: number, play: boolean) => void,
    onWeakNetworkStall?: (position: number) => boolean,
) => {
    if (!/^http:\/\/127\.0\.0\.1:\d+\/(?:audio|remote-audio)\//.test(url)) return null;
    const plugin = readTvNativePlaybackPlugin();
    if (!plugin?.carAudio) return null;
    const invoke = plugin.carAudio.bind(plugin);
    const request = `${Date.now()}-${++sequence}`;
    let active = true;
    const isActive = () => active;
    let connected = false;
    let playing = play;
    let current = position;
    let seekVersion = 0;
    let ended = false;
    let bufferingSince: number | undefined;
    let timer: number | undefined;
    let polling = false;
    let endListener: { remove: () => Promise<void> | void } | undefined;
    const command = (action: Action, extra: { position?: number; url?: string; songKey?: string; play?: boolean } = {}) =>
        invoke({ action, request, ...extra }).catch((): Snapshot => ({ accepted: false }));
    const readSpectrum = async () => {
        try {
            const response = await invoke({ action: 'spectrum', request });
            return isActive() && response.accepted && typeof response.pcm === 'string' ? response.pcm : undefined;
        } catch {
            return undefined;
        }
    };
    const dispose = () => {
        if (!active) return;
        active = false;
        if (spectrumReader === readSpectrum) spectrumReader = undefined;
        window.clearTimeout(timer);
        void endListener?.remove();
        if (connected) void command('release');
    };
    const fallBackToWebAudio = () => {
        if (!isActive()) return;
        dispose();
        fallback(current, playing);
    };
    const poll = async () => {
        if (!isActive() || polling) return;
        window.clearTimeout(timer);
        polling = true;
        const version = seekVersion;
        const requestedPlay = playing;
        const snapshot = await command('state');
        polling = false;
        if (!isActive()) return;
        if (version !== seekVersion) {
            timer = window.setTimeout(() => void poll(), document.hidden ? 1000 : 200);
            return;
        }
        if (snapshot.accepted) {
            if (snapshot.position !== undefined) current = snapshot.position;
            if (requestedPlay === playing && snapshot.playWhenReady !== undefined) playing = snapshot.playWhenReady;
        }
        if (!snapshot.accepted || snapshot.state === 'error') {
            fallBackToWebAudio();
            return;
        }
        if (onWeakNetworkStall && snapshot.state === 'loading' && requestedPlay && playing
            && navigator.onLine && isCarWeakConnection()) {
            const now = performance.now();
            bufferingSince ??= now;
            if (now - bufferingSince >= 12000) {
                bufferingSince = Infinity;
                if (!onWeakNetworkStall(current)) fallBackToWebAudio();
                if (!isActive()) return;
            }
        } else {
            bufferingSince = undefined;
        }
        const wasEnded = ended;
        ended = snapshot.state === 'ended';
        if (!ended || !wasEnded) onState({ ...snapshot, position: current });
        if (isActive()) timer = window.setTimeout(() => void poll(), document.hidden ? 1000 : 200);
    };
    const connect = async (attempt: number) => {
        if (!isActive()) return;
        const requestedPlay = playing;
        const requestedPosition = current;
        const result = await command('load', { url, songKey, play: requestedPlay, position: requestedPosition });
        if (!isActive()) {
            if (result.accepted) void command('release');
            return;
        }
        if (!result.accepted) {
            if (attempt < 5) timer = window.setTimeout(() => void connect(attempt + 1), 250);
            else fallBackToWebAudio();
            return;
        }
        connected = true;
        spectrumReader = readSpectrum;
        if (current !== requestedPosition) void command('seek', { position: current });
        if (playing !== requestedPlay) void command(playing ? 'play' : 'pause');
        void poll();
    };
    void Promise.resolve(plugin.addListener('carAudioEnded', event => {
        if (connected && event.request === request) void poll();
    })).then(handle => {
        if (isActive()) endListener = handle;
        else void handle.remove();
    }).catch(() => undefined);
    timer = window.setTimeout(() => void connect(0), 0);
    return {
        dispose,
        play: () => {
            playing = true;
            if (connected) void command('play');
        },
        pause: () => {
            playing = false;
            bufferingSince = undefined;
            if (connected) void command('pause');
        },
        seekTo: (seconds: number) => {
            current = seconds;
            seekVersion++;
            ended = false;
            if (connected) void command('seek', { position: seconds });
        },
    };
};
