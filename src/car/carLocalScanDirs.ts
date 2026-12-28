// Persisted local music scan directory filters for Android car builds.

export const CAR_LOCAL_SCAN_DIRS_STORAGE_KEY = 'folia_car_local_scan_dirs';

export type CarLocalDirectoryOption = {
    label: string;
    path: string;
};

const FALLBACK_DIRECTORIES: CarLocalDirectoryOption[] = [
    { label: 'Music', path: '/storage/emulated/0/Music' },
    { label: 'Download', path: '/storage/emulated/0/Download' },
];

export const normalizeCarLocalDirPath = (rawPath: string): string => {
    const trimmed = rawPath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    return trimmed;
};

export const getCarLocalScanDirs = (): string[] => {
    if (typeof localStorage === 'undefined') return [];
    try {
        const raw = localStorage.getItem(CAR_LOCAL_SCAN_DIRS_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const seen = new Set<string>();
        const result: string[] = [];
        for (const item of parsed) {
            if (typeof item !== 'string') continue;
            const normalized = normalizeCarLocalDirPath(item);
            if (!normalized || seen.has(normalized)) continue;
            seen.add(normalized);
            result.push(normalized);
        }
        return result;
    } catch {
        return [];
    }
};

export const setCarLocalScanDirs = (dirs: string[]): string[] => {
    const seen = new Set<string>();
    const normalized: string[] = [];
    for (const dir of dirs) {
        const value = normalizeCarLocalDirPath(dir);
        if (!value || seen.has(value)) continue;
        seen.add(value);
        normalized.push(value);
    }
    if (typeof localStorage !== 'undefined') {
        if (normalized.length === 0) localStorage.removeItem(CAR_LOCAL_SCAN_DIRS_STORAGE_KEY);
        else localStorage.setItem(CAR_LOCAL_SCAN_DIRS_STORAGE_KEY, JSON.stringify(normalized));
    }
    return normalized;
};

export const listNativeLocalMusicDirectories = async (): Promise<CarLocalDirectoryOption[]> => {
    if (typeof window === 'undefined') return FALLBACK_DIRECTORIES;
    const capacitor = (window as unknown as {
        Capacitor?: {
            getPlatform?: () => string;
            Plugins?: {
                FoliaNative?: {
                    listLocalMusicDirectories?: () => Promise<{ directories?: CarLocalDirectoryOption[] }>;
                };
            };
        };
    }).Capacitor;
    if (capacitor?.getPlatform?.() !== 'android') return FALLBACK_DIRECTORIES;
    const plugin = capacitor.Plugins?.FoliaNative;
    if (!plugin?.listLocalMusicDirectories) return FALLBACK_DIRECTORIES;
    try {
        const response = await plugin.listLocalMusicDirectories();
        const list = Array.isArray(response?.directories) ? response.directories : [];
        return list.length > 0 ? list : FALLBACK_DIRECTORIES;
    } catch {
        return FALLBACK_DIRECTORIES;
    }
};
