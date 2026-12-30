// Directory picker choices for the Android car local library.

export type CarLocalDirectoryOption = {
    label: string;
    path: string;
    kind?: 'internal' | 'usb' | 'folder';
};

export type CarLocalDirectoryBrowseResult = {
    currentPath: string | null;
    parentPath: string | null;
    directories: CarLocalDirectoryOption[];
    needsAllFilesAccess: boolean;
};

const FALLBACK_DIRECTORIES: CarLocalDirectoryOption[] = [
    { label: 'Music', path: '/storage/emulated/0/Music' },
    { label: 'Download', path: '/storage/emulated/0/Download' },
];

const FALLBACK_ROOT_PATH = '/storage/emulated/0';

type CarDirectoryNativePlugin = {
    listLocalMusicDirectories?: () => Promise<{ directories?: CarLocalDirectoryOption[] } | undefined>;
    browseLocalDirectories?: (options?: { path?: string }) => Promise<{
        currentPath?: string | null;
        parentPath?: string | null;
        directories?: CarLocalDirectoryOption[];
        needsAllFilesAccess?: boolean;
    } | undefined>;
};

const readDirectoryPlugin = (): CarDirectoryNativePlugin | null => {
    if (typeof window === 'undefined') return null;
    const capacitor = (window as unknown as {
        Capacitor?: {
            getPlatform?: () => string;
            Plugins?: { FoliaNative?: CarDirectoryNativePlugin };
        };
    }).Capacitor;
    if (capacitor?.getPlatform?.() !== 'android') return null;
    return capacitor.Plugins?.FoliaNative ?? null;
};

export const listNativeLocalMusicDirectories = async (): Promise<CarLocalDirectoryOption[]> => {
    const plugin = readDirectoryPlugin();
    if (!plugin?.listLocalMusicDirectories) return FALLBACK_DIRECTORIES;
    try {
        const response = await plugin.listLocalMusicDirectories();
        const list = Array.isArray(response?.directories) ? response.directories : [];
        return list.length > 0 ? list : FALLBACK_DIRECTORIES;
    } catch {
        return FALLBACK_DIRECTORIES;
    }
};

const fallbackBrowse = (path?: string): CarLocalDirectoryBrowseResult => {
    if (!path) {
        return {
            currentPath: null,
            parentPath: null,
            directories: [{ label: 'Internal', path: FALLBACK_ROOT_PATH, kind: 'internal' }],
            needsAllFilesAccess: false,
        };
    }
    if (path === FALLBACK_ROOT_PATH) {
        return {
            currentPath: FALLBACK_ROOT_PATH,
            parentPath: null,
            directories: FALLBACK_DIRECTORIES.map(item => ({ ...item, kind: 'folder' })),
            needsAllFilesAccess: false,
        };
    }
    return {
        currentPath: path,
        parentPath: FALLBACK_ROOT_PATH,
        directories: [],
        needsAllFilesAccess: false,
    };
};

export const browseNativeLocalDirectories = async (
    path?: string,
): Promise<CarLocalDirectoryBrowseResult> => {
    const plugin = readDirectoryPlugin();
    if (!plugin?.browseLocalDirectories) return fallbackBrowse(path);
    try {
        const response = await plugin.browseLocalDirectories(path ? { path } : {});
        return {
            currentPath: typeof response?.currentPath === 'string' ? response.currentPath : null,
            parentPath: typeof response?.parentPath === 'string' ? response.parentPath : null,
            directories: Array.isArray(response?.directories) ? response.directories : [],
            needsAllFilesAccess: response?.needsAllFilesAccess === true,
        };
    } catch {
        return fallbackBrowse(path);
    }
};
