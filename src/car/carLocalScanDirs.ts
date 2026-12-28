// Directory picker choices for the Android car local library.

export type CarLocalDirectoryOption = {
    label: string;
    path: string;
};

const FALLBACK_DIRECTORIES: CarLocalDirectoryOption[] = [
    { label: 'Music', path: '/storage/emulated/0/Music' },
    { label: 'Download', path: '/storage/emulated/0/Download' },
];

export const listNativeLocalMusicDirectories = async (): Promise<CarLocalDirectoryOption[]> => {
    if (typeof window === 'undefined') return FALLBACK_DIRECTORIES;
    const capacitor = (window as unknown as {
        Capacitor?: {
            getPlatform?: () => string;
            Plugins?: {
                FoliaNative?: {
                    listLocalMusicDirectories?: () => Promise<{ directories?: CarLocalDirectoryOption[] } | undefined>;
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
