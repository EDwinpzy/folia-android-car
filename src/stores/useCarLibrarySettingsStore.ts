import { create } from 'zustand';
import { getStoredJson, removeStoredKey, setStoredJson } from './storagePrimitives';

// Keep the existing Android car directory preference and normalize older saved values on load.
const CAR_LOCAL_SCAN_DIRS_STORAGE_KEY = 'folia_car_local_scan_dirs';

export const normalizeCarLocalDirPath = (path: string): string =>
    path.trim().replace(/\\/g, '/').replace(/\/+$/, '');

const normalizeDirectories = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((item): item is string => typeof item === 'string')
        .map(normalizeCarLocalDirPath).filter(Boolean))];
};

const readDirectories = (): string[] => {
    try {
        return normalizeDirectories(getStoredJson<unknown>(CAR_LOCAL_SCAN_DIRS_STORAGE_KEY, []));
    } catch {
        return [];
    }
};

export const useCarLibrarySettingsStore = create<{
    directories: string[];
    setDirectories: (directories: string[]) => void;
}>(set => ({
    directories: readDirectories(),
    setDirectories: value => {
        const directories = normalizeDirectories(value);
        if (directories.length) setStoredJson(CAR_LOCAL_SCAN_DIRS_STORAGE_KEY, directories);
        else removeStoredKey(CAR_LOCAL_SCAN_DIRS_STORAGE_KEY);
        set({ directories });
    },
}));
