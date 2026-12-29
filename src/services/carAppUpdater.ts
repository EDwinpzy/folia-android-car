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
    errorCode?: string;
    currentVersion: string;
    tag: string;
    versionName: string;
    notes: string;
    skipped?: boolean;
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

const AUTO_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_CHECK_DELAY_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 60 * 60 * 1000;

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
let downloadInFlight: Promise<CarUpdateSnapshot> | null = null;
let initialTimer: number | null = null;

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
            const message = error instanceof Error ? error.message : String(error);
            emit({ state: 'error', error: message, errorCode: 'download_generic' });
            return snapshot;
        })
        .finally(() => { downloadInFlight = null; });
    return downloadInFlight;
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
        const nextState = UPDATE_STATES.has(result.state as CarUpdateState)
            ? (result.state as CarUpdateState)
            : snapshot.state;
        const shouldPrompt = result.skipped !== true && isPromptableState(nextState);
        emit(result, shouldPrompt ? true : undefined);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emit({ state: 'error', error: message, errorCode: 'generic' });
    }
    return snapshot;
};

export const initCarAppUpdater = async (_autoEnabled?: boolean): Promise<void> => {
    const plugin = getNativePlugin();
    if (!plugin) {
        snapshot = { ...snapshot, supported: false };
        emit({ state: 'unsupported' }, false);
        return;
    }
    if (!snapshot.supported) snapshot = { ...snapshot, supported: true };
    if (plugin.setAutoEnabled) {
        try { await plugin.setAutoEnabled({ enabled: false }); } catch { /* optional */ }
    }
    if (!initialized) {
        initialized = true;
        try {
            if (plugin.addListener) await plugin.addListener('updateState', status => emit(status));
        } catch {
            // Polling below still keeps the UI in sync if event subscription fails.
        }
        try {
            const current = await plugin.getStatus();
            const currentState = UPDATE_STATES.has(current.state as CarUpdateState)
                ? (current.state as CarUpdateState)
                : snapshot.state;
            emit(current, isPromptableState(currentState) ? true : undefined);
        } catch {
            // Status is hydrated by checkNow.
        }
        window.setInterval(() => {
            void runCheck(false);
        }, PERIODIC_CHECK_INTERVAL_MS);
    }
    if (initialTimer !== null) return;
    initialTimer = window.setTimeout(() => {
        initialTimer = null;
        void runCheck(false);
    }, INITIAL_CHECK_DELAY_MS);
};

export const carAppUpdater = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    },
    setAutoEnabled: (_enabled: boolean) => void initCarAppUpdater(),
    openPrompt: () => {
        if (!snapshot.promptOpen) emit({}, true);
    },
    dismissPrompt: () => {
        if (snapshot.promptOpen) emit({}, false);
    },
    manualCheck: () => runCheck(true),
    downloadAndInstall: () => runDownload(false),
    openInstaller: async () => {
        const plugin = getNativePlugin();
        if (!plugin) return;
        try {
            emit(await plugin.openInstaller());
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            emit({ state: 'error', error: message, errorCode: 'generic' });
        }
    },
};
