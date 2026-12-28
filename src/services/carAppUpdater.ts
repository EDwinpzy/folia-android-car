// Singleton frontend bridge for GitHub car updates: one native listener, one shared progress state.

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
    currentVersion: string;
    tag: string;
    versionName: string;
    notes: string;
    skipped?: boolean;
};

export type CarUpdateSnapshot = {
    supported: boolean;
    busy: boolean;
    state: CarUpdateState;
    percent: number;
    error: string;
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

const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const INITIAL_CHECK_DELAY_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 30 * 60 * 1000;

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
    if (typeof raw?.currentVersion === 'string') partial.currentVersion = raw.currentVersion;
    if (typeof raw?.versionName === 'string') partial.versionName = raw.versionName;
    if (typeof raw?.tag === 'string') partial.tag = raw.tag;
    if (typeof raw?.notes === 'string') partial.notes = raw.notes;
    return partial;
};

let snapshot: CarUpdateSnapshot = {
    supported: true,
    busy: false,
    state: 'idle',
    percent: 0,
    error: '',
    currentVersion: '',
    versionName: '',
    tag: '',
    notes: '',
};
const listeners = new Set<() => void>();
let initialized = false;
let autoEnabledFlag = true;
let autoTriggeredForTag = '';
let downloadInFlight: Promise<CarUpdateSnapshot> | null = null;
let initialTimer: number | null = null;

const emit = (partial: Partial<CarUpdateStatus>) => {
    const merged = { ...snapshot, ...parseStatus(partial) };
    snapshot = {
        ...merged,
        supported: partial.state === 'unsupported' ? false : merged.supported,
        busy: merged.state === 'checking' || merged.state === 'downloading' || merged.state === 'installing',
    };
    for (const listener of listeners) listener();
};

const runDownload = (automatic: boolean): Promise<CarUpdateSnapshot> => {
    const plugin = getNativePlugin();
    if (!plugin) return Promise.resolve(snapshot);
    if (downloadInFlight) return downloadInFlight;
    downloadInFlight = plugin.downloadAndInstall({ auto: automatic })
        .then(result => {
            emit(result);
            return snapshot;
        })
        .catch((error: unknown) => {
            emit({ state: 'error', error: error instanceof Error ? error.message : String(error) });
            return snapshot;
        })
        .finally(() => { downloadInFlight = null; });
    return downloadInFlight;
};

const runCheck = async (manual: boolean, allowAutoInstall: boolean): Promise<CarUpdateSnapshot> => {
    const plugin = getNativePlugin();
    if (!plugin) return snapshot;
    try {
        const result = await plugin.checkNow({
            manual,
            intervalMs: manual ? 0 : AUTO_CHECK_INTERVAL_MS,
        });
        emit(result);
        if (allowAutoInstall && result.skipped !== true && snapshot.state === 'available'
            && autoEnabledFlag && snapshot.tag && snapshot.tag !== autoTriggeredForTag) {
            const tagAtStart = snapshot.tag;
            autoTriggeredForTag = tagAtStart;
            void runDownload(true).then(downloaded => {
                if (downloaded.state === 'error' && snapshot.tag === tagAtStart) autoTriggeredForTag = '';
            });
        }
    } catch (error) {
        emit({ state: 'error', error: error instanceof Error ? error.message : String(error) });
    }
    return snapshot;
};

export const initCarAppUpdater = async (autoEnabled: boolean): Promise<void> => {
    autoEnabledFlag = autoEnabled;
    const plugin = getNativePlugin();
    if (!plugin) {
        snapshot = { ...snapshot, supported: false };
        emit({ state: 'unsupported' });
        return;
    }
    if (!snapshot.supported) snapshot = { ...snapshot, supported: true };
    if (plugin.setAutoEnabled) {
        try { await plugin.setAutoEnabled({ enabled: autoEnabledFlag }); } catch { /* optional */ }
    }
    if (!initialized) {
        initialized = true;
        try {
            if (plugin.addListener) await plugin.addListener('updateState', status => emit(status));
        } catch {
            // Polling below still keeps the UI in sync if event subscription fails.
        }
        try {
            emit(await plugin.getStatus());
        } catch {
            // Status is hydrated by checkNow.
        }
        window.setInterval(() => {
            void runCheck(false, autoEnabledFlag);
        }, PERIODIC_CHECK_INTERVAL_MS);
    }
    if (!autoEnabledFlag) {
        if (initialTimer !== null) {
            window.clearTimeout(initialTimer);
            initialTimer = null;
        }
        return;
    }
    if (initialTimer !== null) return;
    initialTimer = window.setTimeout(() => {
        initialTimer = null;
        if (autoEnabledFlag) void runCheck(false, true);
    }, INITIAL_CHECK_DELAY_MS);
};

export const carAppUpdater = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    },
    setAutoEnabled: (enabled: boolean) => void initCarAppUpdater(enabled),
    manualCheck: () => {
        if (snapshot.state === 'error') autoTriggeredForTag = '';
        return runCheck(true, false);
    },
    downloadAndInstall: () => runDownload(false),
    openInstaller: async () => {
        const plugin = getNativePlugin();
        if (!plugin) return;
        try {
            emit(await plugin.openInstaller());
        } catch (error) {
            emit({ state: 'error', error: error instanceof Error ? error.message : String(error) });
        }
    },
};
