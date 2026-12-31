// Synchronous native SharedPreferences backup and restore for car WebView settings across APK upgrades.

export type CarSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

export type NativeCarSettingsBridge = {
    readSnapshot?: () => string;
    writeSnapshot?: (json: string) => boolean;
    flushSnapshot?: (json: string) => boolean;
};

// Whitelist of lightweight non-credential car settings preserved across APK upgrades.
export const CAR_PERSISTED_SETTING_KEYS = [
    'folia_car_player_look',
    'folia_car_auto_resume',
    'folia_car_recommend_target',
    'folia_car_local_scan_dirs',
    'folia_car_auto_update',
    'folia_tv_play_mode',
    'folia_car_playback_position',
    'active_online_provider_id',
    'folia_app_language',
    'player_volume',
    'player_is_muted',
] as const;

const ALLOWED_KEYS = new Set<string>(CAR_PERSISTED_SETTING_KEYS);
const MAX_VALUE_CHARS = 16_384;

let lastSyncedJson: string | null = null;

const resolveBridge = (): NativeCarSettingsBridge | null => {
    if (typeof window === 'undefined') return null;
    const bridge = (window as unknown as {
        FoliaCarSettingsBridge?: NativeCarSettingsBridge;
    }).FoliaCarSettingsBridge;
    return bridge && typeof bridge === 'object' ? bridge : null;
};

const resolveStorage = (): CarSettingsStorage | null => {
    try {
        if (typeof localStorage === 'undefined') return null;
        return localStorage;
    } catch {
        return null;
    }
};

// Parses a native snapshot JSON object and keeps only whitelisted string entries.
export const parseCarSettingsSnapshot = (raw: string | null | undefined): Record<string, string> => {
    if (typeof raw !== 'string' || !raw.trim()) return {};
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const result: Record<string, string> = {};
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (!ALLOWED_KEYS.has(key)) continue;
            if (typeof value !== 'string' || value.length > MAX_VALUE_CHARS) continue;
            result[key] = value;
        }
        return result;
    } catch {
        return {};
    }
};

const restoreWithStatus = (
    storage: CarSettingsStorage | null = resolveStorage(),
    bridge: NativeCarSettingsBridge | null = resolveBridge(),
): { restored: string[]; ok: boolean } => {
    if (!storage || !bridge?.readSnapshot) return { restored: [], ok: false };
    let raw: string;
    try {
        raw = bridge.readSnapshot();
    } catch {
        return { restored: [], ok: false };
    }
    const snapshot = parseCarSettingsSnapshot(raw);
    const restored: string[] = [];
    let ok = true;
    for (const key of CAR_PERSISTED_SETTING_KEYS) {
        const backupValue = snapshot[key];
        if (backupValue === undefined) continue;
        try {
            if (storage.getItem(key) === null) {
                storage.setItem(key, backupValue);
                restored.push(key);
            }
        } catch {
            ok = false;
        }
    }
    return { restored, ok };
};

// Restores missing car settings from native SharedPreferences without overwriting live localStorage entries.
export const restoreCarSettingsFromNativeBackup = (
    storage: CarSettingsStorage | null = resolveStorage(),
    bridge: NativeCarSettingsBridge | null = resolveBridge(),
): string[] => restoreWithStatus(storage, bridge).restored;

const trySerializeCarSettingsSnapshot = (
    storage: Pick<Storage, 'getItem'> | null,
): string | null => {
    if (!storage) return null;
    const payload: Record<string, string> = {};
    for (const key of CAR_PERSISTED_SETTING_KEYS) {
        try {
            const value = storage.getItem(key);
            if (typeof value === 'string' && value.length <= MAX_VALUE_CHARS) {
                payload[key] = value;
            }
        } catch {
            return null;
        }
    }
    return JSON.stringify(payload);
};

// Builds a deterministic JSON snapshot of current whitelisted car settings from localStorage.
export const serializeCarSettingsSnapshot = (
    storage: Pick<Storage, 'getItem'> | null = resolveStorage(),
): string => trySerializeCarSettingsSnapshot(storage) ?? '{}';

// Mirrors current car settings to native SharedPreferences; flush commits synchronously before APK install.
export const syncCarSettingsToNativeBackup = (
    options: { flush?: boolean; storage?: Pick<Storage, 'getItem'> | null; bridge?: NativeCarSettingsBridge | null } = {},
): boolean => {
    const bridge = options.bridge !== undefined ? options.bridge : resolveBridge();
    if (!bridge) return false;
    const storage = options.storage !== undefined ? options.storage : resolveStorage();
    const serialized = trySerializeCarSettingsSnapshot(storage);
    if (serialized === null) return false;
    if (!options.flush && serialized === lastSyncedJson) return false;
    try {
        const writer = options.flush
            ? (bridge.flushSnapshot ?? bridge.writeSnapshot)
            : bridge.writeSnapshot;
        if (!writer) return false;
        const ok = writer.call(bridge, serialized) !== false;
        if (ok) lastSyncedJson = serialized;
        return ok;
    } catch {
        return false;
    }
};

// Runs once before any car store initializes so restored keys are visible to initial store reads.
export const bootstrapCarSettingsBackup = (
    storage: CarSettingsStorage | null = resolveStorage(),
    bridge: NativeCarSettingsBridge | null = resolveBridge(),
): string[] => {
    const { restored, ok } = restoreWithStatus(storage, bridge);
    if (ok) {
        syncCarSettingsToNativeBackup({ storage, bridge });
    }
    return restored;
};

export const resetCarSettingsBackupSyncCacheForTest = (): void => {
    lastSyncedJson = null;
};
