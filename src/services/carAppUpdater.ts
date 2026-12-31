// Singleton frontend bridge for GitHub car updates: one native listener, one shared progress state.
import { syncCarSettingsToNativeBackup } from './carSettingsBackup';

export type CarUpdateState =
    | 'idle'
    | 'checking'
    | 'up-to-date'
    | 'available'
    | 'downloading'
    | 'ready'
    | 'installing'
    | 'permission-required'
    | 'error'
    | 'unsupported';

export type CarUpdateStatus = {
    state: string;
    percent: number;
    error: string;
    errorCode?: string;
    currentVersion: string;
    tag: string;
    versionName: string;
    notes: string;
    skipped?: boolean;
    alreadyPrompted?: boolean;
    retryAfterMs?: number;
};

export type CarUpdateSnapshot = {
    supported: boolean;
    busy: boolean;
    promptOpen: boolean;
    state: CarUpdateState;
    percent: number;
    error: string;
    errorCode: string;
    currentVersion: string;
    versionName: string;
    tag: string;
    notes: string;
};

type NativeUpdatePlugin = {
    getStatus: () => Promise<Partial<CarUpdateStatus>>;
    checkNow: (options: { manual?: boolean; intervalMs?: number }) => Promise<Partial<CarUpdateStatus>>;
    downloadAndInstall: (options?: { auto?: boolean }) => Promise<Partial<CarUpdateStatus>>;
    openInstaller: () => Promise<Partial<CarUpdateStatus>>;
    setAutoEnabled?: (options: { enabled: boolean }) => Promise<void>;
    addListener?: (
        event: string,
        listener: (status: Partial<CarUpdateStatus>) => void,
    ) => Promise<{ remove: () => Promise<void> } | { remove: () => void }>;
};

const UPDATE_STATES = new Set<CarUpdateState>([
    'idle', 'checking', 'up-to-date', 'available', 'downloading', 'ready',
    'installing', 'permission-required', 'error', 'unsupported',
]);
const NON_RETRYABLE_VERIFY_ERRORS = new Set([
    'signature_mismatch',
    'package_mismatch',
    'version_too_low',
]);

const AUTO_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_CHECK_DELAY_MS = 15_000;

const getNativePlugin = (): NativeUpdatePlugin | null => {
    if (typeof window === 'undefined') return null;
    const capacitor = (window as unknown as {
        Capacitor?: {
            getPlatform?: () => string;
            Plugins?: { FoliaAppUpdater?: NativeUpdatePlugin };
        };
    }).Capacitor;
    if (capacitor?.getPlatform?.() !== 'android') return null;
    return capacitor.Plugins?.FoliaAppUpdater ?? null;
};

const parseStatus = (raw: Partial<CarUpdateStatus> | null | undefined): Partial<CarUpdateSnapshot> => {
    const partial: Partial<CarUpdateSnapshot> = {};
    if (raw && UPDATE_STATES.has(raw.state as CarUpdateState)) partial.state = raw.state as CarUpdateState;
    if (typeof raw?.percent === 'number') partial.percent = Math.max(0, Math.min(100, raw.percent || 0));
    if (typeof raw?.error === 'string') partial.error = raw.error;
    if (typeof raw?.errorCode === 'string') partial.errorCode = raw.errorCode;
    if (typeof raw?.currentVersion === 'string') partial.currentVersion = raw.currentVersion;
    if (typeof raw?.versionName === 'string') partial.versionName = raw.versionName;
    if (typeof raw?.tag === 'string') partial.tag = raw.tag;
    if (typeof raw?.notes === 'string') partial.notes = raw.notes;
    return partial;
};

let snapshot: CarUpdateSnapshot = {
    supported: true,
    busy: false,
    promptOpen: false,
    state: 'idle',
    percent: 0,
    error: '',
    errorCode: '',
    currentVersion: '',
    versionName: '',
    tag: '',
    notes: '',
};
const listeners = new Set<() => void>();
let initialized = false;
let autoEnabled = true;
let nextAutoCheckDelay = AUTO_CHECK_INTERVAL_MS;
let downloadInFlight: { automatic: boolean; result: Promise<CarUpdateSnapshot> } | null = null;
let incompatibleTag = '';

export const isNonRetryableCarUpdateError = (errorCode: string): boolean => (
    NON_RETRYABLE_VERIFY_ERRORS.has(errorCode)
);

const isPromptableState = (state: CarUpdateState): boolean => (
    state === 'available' || state === 'ready'
);

const emit = (partial: Partial<CarUpdateStatus>, promptOpenOverride?: boolean) => {
    const merged = { ...snapshot, ...parseStatus(partial) };
    const nextPromptOpen = promptOpenOverride !== undefined
        ? promptOpenOverride
        : merged.state === 'up-to-date' || merged.state === 'unsupported'
            ? false
            : merged.promptOpen;
    snapshot = {
        ...merged,
        promptOpen: nextPromptOpen,
        supported: partial.state === 'unsupported' ? false : merged.supported,
        busy: merged.state === 'checking' || merged.state === 'downloading' || merged.state === 'installing',
    };
    for (const listener of listeners) listener();
};

const openInstaller = async (): Promise<CarUpdateSnapshot> => {
    const plugin = getNativePlugin();
    if (!plugin) return snapshot;
    try {
        syncCarSettingsToNativeBackup({ flush: true });
        emit(await plugin.openInstaller());
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emit({ state: 'error', error: message, errorCode: 'generic' });
    }
    return snapshot;
};

const runDownload = (automatic: boolean): Promise<CarUpdateSnapshot> => {
    const plugin = getNativePlugin();
    if (!plugin) return Promise.resolve(snapshot);
    if (downloadInFlight) {
        if (automatic || !downloadInFlight.automatic) return downloadInFlight.result;
        return downloadInFlight.result.then(status => {
            if (status.state === 'ready' || status.state === 'permission-required') return openInstaller();
            if (status.state === 'available'
                || (status.state === 'error' && status.errorCode.startsWith('download_'))) return runDownload(false);
            return status;
        });
    }
    syncCarSettingsToNativeBackup({ flush: true });
    const result = plugin.downloadAndInstall({ auto: automatic })
        .then(result => {
            const nextState = UPDATE_STATES.has(result.state as CarUpdateState)
                ? (result.state as CarUpdateState)
                : snapshot.state;
            const nextErrorCode = typeof result.errorCode === 'string' ? result.errorCode : '';
            const nextTag = typeof result.tag === 'string' ? result.tag : snapshot.tag;
            if (nextState === 'error' && isNonRetryableCarUpdateError(nextErrorCode) && nextTag) {
                incompatibleTag = nextTag;
            } else if (nextState === 'ready' || nextState === 'up-to-date') {
                incompatibleTag = '';
            }
            const shouldPrompt = nextState === 'permission-required'
                || (nextState === 'ready' && (!automatic || result.alreadyPrompted !== true));
            emit(result, shouldPrompt ? true : undefined);
            return snapshot;
        })
        .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            emit({ state: 'error', error: message, errorCode: 'download_generic' });
            return snapshot;
        })
        .finally(() => { downloadInFlight = null; });
    downloadInFlight = { automatic, result };
    return result;
};

const runCheck = async (manual: boolean): Promise<CarUpdateSnapshot> => {
    const plugin = getNativePlugin();
    if (!plugin) {
        snapshot = { ...snapshot, supported: false };
        emit({ state: 'unsupported' }, false);
        return snapshot;
    }
    if (!snapshot.supported) snapshot = { ...snapshot, supported: true };
    try {
        const result = await plugin.checkNow({
            manual,
            intervalMs: manual ? 0 : AUTO_CHECK_INTERVAL_MS,
        });
        if (!manual && result.skipped && typeof result.retryAfterMs === 'number' && Number.isFinite(result.retryAfterMs)) {
            nextAutoCheckDelay = Math.max(1_000, Math.min(AUTO_CHECK_INTERVAL_MS, result.retryAfterMs));
        }
        const nextState = UPDATE_STATES.has(result.state as CarUpdateState)
            ? (result.state as CarUpdateState)
            : snapshot.state;
        if (result.tag && incompatibleTag && result.tag !== incompatibleTag) {
            incompatibleTag = '';
        }
        const isKnownIncompatible = Boolean(result.tag) && result.tag === incompatibleTag;
        const canPrompt = manual || result.alreadyPrompted !== true;
        const shouldAutoDownload = autoEnabled
            && Boolean(result.tag)
            && !isKnownIncompatible
            && (manual
                ? nextState === 'available'
                : canPrompt && (nextState === 'ready' || nextState === 'available'));
        const shouldPrompt = canPrompt && isPromptableState(nextState)
            && (manual
                ? true
                : nextState === 'ready' || (!shouldAutoDownload && !isKnownIncompatible && result.skipped !== true));
        emit(result, shouldPrompt ? true : undefined);
        if (shouldAutoDownload) {
            return await runDownload(true);
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emit({ state: 'error', error: message, errorCode: 'generic' });
    }
    return snapshot;
};

const syncAutoEnabled = async (enabled: boolean): Promise<void> => {
    autoEnabled = enabled;
    try {
        await getNativePlugin()?.setAutoEnabled?.({ enabled });
    } catch (error) {
        console.warn('[Car Update] Unable to synchronize automatic downloads', error);
    }
};

const scheduleAutoCheck = (delay: number): void => {
    window.setTimeout(() => {
        nextAutoCheckDelay = AUTO_CHECK_INTERVAL_MS;
        void runCheck(false).finally(() => scheduleAutoCheck(nextAutoCheckDelay));
    }, delay);
};

export const initCarAppUpdater = async (enabled = true): Promise<void> => {
    const plugin = getNativePlugin();
    if (!plugin) {
        snapshot = { ...snapshot, supported: false };
        emit({ state: 'unsupported' }, false);
        return;
    }
    if (!snapshot.supported) snapshot = { ...snapshot, supported: true };
    if (initialized) return;
    initialized = true;
    await syncAutoEnabled(enabled);
    try {
        if (plugin.addListener) await plugin.addListener('updateState', status => {
            const shouldPrompt = status.state === 'permission-required'
                || (status.state === 'ready' && !status.alreadyPrompted);
            emit(status, shouldPrompt ? true : undefined);
        });
    } catch {
        // Polling below still keeps the UI in sync if event subscription fails.
    }
    try {
        const current = await plugin.getStatus();
        const currentState = UPDATE_STATES.has(current.state as CarUpdateState)
            ? (current.state as CarUpdateState)
            : snapshot.state;
        const canPrompt = current.alreadyPrompted !== true;
        const shouldAutoDownload = autoEnabled && canPrompt && Boolean(current.tag) && currentState === 'available';
        const shouldPrompt = canPrompt && isPromptableState(currentState) && !shouldAutoDownload;
        emit(current, shouldPrompt ? true : undefined);
        if (shouldAutoDownload) void runDownload(true);
    } catch {
        // Status is hydrated by checkNow.
    }
    scheduleAutoCheck(INITIAL_CHECK_DELAY_MS);
};

export const carAppUpdater = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    },
    setAutoEnabled: (enabled: boolean) => void syncAutoEnabled(enabled),
    openPrompt: () => {
        if (!snapshot.promptOpen) emit({}, true);
    },
    dismissPrompt: () => {
        if (snapshot.promptOpen) emit({}, false);
    },
    manualCheck: () => runCheck(true),
    downloadAndInstall: () => runDownload(false),
    openInstaller,
};
