import { PlayerState } from '../types';
import { currentTime } from '../stores/motionSignals';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { omni } from './onlineMusic/omni';
import { buildWidgetLyricLines, type WidgetLyricLine } from '../utils/lyrics/widgetLyricLines';
import {
    selectDisplayDuration,
    selectDisplayLyrics,
    selectDisplayPlayerState,
    selectDisplaySong,
    usePlaybackStore,
} from '../stores/usePlaybackStore';

type NativePlaybackPlugin = {
    updatePlaybackState: (state: Record<string, unknown>) => Promise<unknown>;
    clearPlaybackState: () => Promise<unknown>;
    addListener: (
        eventName: string,
        listener: (event: { action?: string }) => void,
    ) => Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
    consumeWidgetMediaActions?: () => Promise<{ actions?: string[] } | undefined>;
    consumeOpenPlayerRequest?: () => Promise<{ open?: boolean } | undefined>;
};

let installed = false;
let mediaActionReady = false;
let pendingWidgetDrainTrigger: (() => void) | null = null;

/** Signals when the mounted App listener is attached so cold-start widget actions are not lost. */
export const registerNativeMediaActionReady = (ready: boolean): void => {
    mediaActionReady = ready;
    if (ready) pendingWidgetDrainTrigger?.();
};

/** Holds cold-start open-player requests until the mounted App registers its handler. */
export const createOpenPlayerLatch = () => {
    let pending = false;
    let handler: (() => void) | null = null;
    return {
        register(next: (() => void) | null): void {
            handler = next;
            if (next && pending) {
                pending = false;
                next();
            }
        },
        request(): void {
            if (handler) handler();
            else pending = true;
        },
    };
};

const openPlayerLatch = createOpenPlayerLatch();

/** Registers the mounted App's open-player callback and replays a cold-start request that arrived before mount. */
export const registerNativeOpenPlayerHandler = (handler: (() => void) | null): void => {
    openPlayerLatch.register(handler);
};

const emitOpenPlayerRequest = (): void => {
    openPlayerLatch.request();
};

type NativePlaybackPayload = {
    title: string;
    artist: string;
    album: string;
    coverUrl: string;
    songKey: string;
    playing: boolean;
    position: number;
    duration: number;
    launchTarget: 'phone';
    lyricLines: WidgetLyricLine[];
};

const readPayload = (): NativePlaybackPayload | null => {
    const state = usePlaybackStore.getState();
    const song = selectDisplaySong(state);
    if (!song) return null;
    return {
        title: song.name || 'Unknown Song',
        artist: song.artists?.map((artist) => artist.name).filter(Boolean).join(' / ') || '',
        album: song.album?.name || '',
        coverUrl: song.album?.coverUrl || (song as unknown as { coverUrl?: string }).coverUrl || '',
        songKey: getPlaybackSongKey(song),
        playing: selectDisplayPlayerState(state) === PlayerState.PLAYING,
        position: Math.max(0, Math.round(currentTime.get() * 1000)),
        duration: Math.max(0, Math.round(selectDisplayDuration(state) * 1000)),
        launchTarget: 'phone',
        lyricLines: buildWidgetLyricLines(selectDisplayLyrics(state)),
    };
};

/**
 * 锁屏元数据里真正会变的东西。
 *
 * store 的订阅回调对任何一次写入都会跑，而每次推送都会让原生侧重走一遍前台服务启动
 * （构建通知 + `startForeground` + 写诊断）——现场报告里 4 秒内攒了 20 次 `service-start`，
 * 就是这个订阅在没有去重的情况下被播放中的状态写入反复触发。
 *
 * 位置不在 store 里（走 motionSignals），所以这里按内容去重：只有这些字段变化才立刻重发，
 * 播放进度交给每秒的心跳带上。
 */
export const buildNativePlaybackIdentity = (payload: NativePlaybackPayload): string => JSON.stringify([
    payload.title,
    payload.artist,
    payload.album,
    payload.coverUrl,
    payload.songKey,
    payload.playing,
    payload.lyricLines,
]);

let lastPushedIdentity = '';

const pushState = (plugin: NativePlaybackPlugin, options: { force?: boolean } = {}) => {
    const payload = readPayload();
    if (!payload) {
        lastPushedIdentity = '';
        void plugin.clearPlaybackState().catch(() => undefined);
        return;
    }
    const identity = buildNativePlaybackIdentity(payload);
    if (!options.force && identity === lastPushedIdentity) return;
    lastPushedIdentity = identity;
    void plugin.updatePlaybackState({
        ...payload,
    }).catch(() => undefined);
};

const dispatchNativeMediaAction = (action: string): void => {
    window.dispatchEvent(new CustomEvent('folia-native-media-action', { detail: { action } }));
};

const isActionReadyInPlaybackStore = (action: string): boolean => {
    const state = usePlaybackStore.getState();
    if (action === 'play' || action === 'toggle') {
        return Boolean(state.audioSrc)
            || Boolean(
                state.currentSong
                && (state.playbackRoute !== 'web' || omni.canPlayExternally(state.currentSong)),
            );
    }
    if (action === 'next' || action === 'previous') {
        return state.playQueue.length > 0 || Boolean(state.currentSong);
    }
    return true;
};

/**
 * Waits until the phone session has enough restored state to handle a batch of cold-start widget
 * actions, and drops actions whose required session state never became available before timeout.
 */
export const filterReadyWidgetActions = (
    actions: string[],
    isReady: (action: string) => boolean = isActionReadyInPlaybackStore,
): string[] => actions.filter(action => typeof action === 'string' && action.length > 0 && isReady(action));

const installWidgetActionBridge = async (plugin: NativePlaybackPlugin): Promise<void> => {
    if (plugin.consumeWidgetMediaActions) {
        const consumeWidgetMediaActions = plugin.consumeWidgetMediaActions.bind(plugin);
        const drainState = { active: false, requested: false };
        const drainWidgetActions = async () => {
            if (!mediaActionReady) return;
            if (drainState.active) {
                drainState.requested = true;
                return;
            }
            drainState.active = true;
            try {
                const deadline = Date.now() + 15000;
                let waitedForSession = false;
                for (;;) {
                    drainState.requested = false;
                    if (!mediaActionReady) return;
                    const response = await consumeWidgetMediaActions();
                    const actions = response?.actions ?? [];
                    if (actions.length === 0) {
                        if (!drainState.requested) return;
                        continue;
                    }
                    if (!waitedForSession) {
                        waitedForSession = true;
                        while (
                            mediaActionReady
                            && !actions.every(action => isActionReadyInPlaybackStore(action))
                            && Date.now() < deadline
                        ) {
                            await new Promise(resolve => window.setTimeout(resolve, 300));
                        }
                    }
                    if (!mediaActionReady) return;
                    for (const action of filterReadyWidgetActions(actions)) {
                        dispatchNativeMediaAction(action);
                    }
                }
            } catch (error) {
                console.warn('[FoliaNativePlayback] Failed to consume widget actions', error);
            } finally {
                drainState.active = false;
                if (drainState.requested && mediaActionReady) {
                    drainState.requested = false;
                    void drainWidgetActions();
                }
            }
        };
        pendingWidgetDrainTrigger = () => { void drainWidgetActions(); };
        try {
            await plugin.addListener('widgetMediaAction', () => { void drainWidgetActions(); });
            void drainWidgetActions();
        } catch (error) {
            console.warn('[FoliaNativePlayback] Failed to listen for widget actions', error);
        }
    }

    if (plugin.consumeOpenPlayerRequest) {
        const consumeOpenPlayerRequest = plugin.consumeOpenPlayerRequest.bind(plugin);
        const drainOpenPlayer = async () => {
            try {
                const response = await consumeOpenPlayerRequest();
                if (response?.open) emitOpenPlayerRequest();
            } catch (error) {
                console.warn('[FoliaNativePlayback] Failed to consume open player request', error);
            }
        };
        try {
            await plugin.addListener('openPlayerRequest', () => { void drainOpenPlayer(); });
            void drainOpenPlayer();
        } catch (error) {
            console.warn('[FoliaNativePlayback] Failed to listen for open player requests', error);
        }
    }
};

export const installNativePlaybackBridge = async (
    plugin: NativePlaybackPlugin,
): Promise<void> => {
    if (installed) return;
    installed = true;

    try {
        await plugin.addListener('mediaAction', ({ action }) => {
            if (!action) return;
            window.dispatchEvent(new CustomEvent('folia-native-media-action', {
                detail: { action },
            }));
        });
    } catch (error) {
        console.warn('[FoliaNativePlayback] Failed to listen for media actions', error);
    }

    await installWidgetActionBridge(plugin);

    usePlaybackStore.subscribe(() => pushState(plugin));
    window.setInterval(() => {
        const state = usePlaybackStore.getState();
        if (selectDisplayPlayerState(state) === PlayerState.PLAYING) {
            pushState(plugin, { force: true });
        }
    }, 1000);
    pushState(plugin);
};
