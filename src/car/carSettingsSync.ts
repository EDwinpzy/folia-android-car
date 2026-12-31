import { syncCarSettingsToNativeBackup } from '../services/carSettingsBackup';
import { useCarLibrarySettingsStore } from '../stores/useCarLibrarySettingsStore';
import { useCarPlaybackSettingsStore } from '../stores/useCarPlaybackSettingsStore';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import { useCarUpdateSettingsStore } from '../stores/useCarUpdateSettingsStore';
import { useOnlineProviderAccountStore } from '../stores/useOnlineProviderAccountStore';

// Keeps the native SharedPreferences backup aligned with every car setting change and lifecycle pause.
let installed = false;

export const installCarSettingsBackupSync = (): void => {
    if (installed || typeof window === 'undefined') return;
    installed = true;

    const sync = () => {
        syncCarSettingsToNativeBackup();
    };
    const flush = () => {
        syncCarSettingsToNativeBackup({ flush: true });
    };

    useCarPlayerSettingsStore.subscribe(sync);
    useCarPlaybackSettingsStore.subscribe(sync);
    useCarLibrarySettingsStore.subscribe(sync);
    useCarUpdateSettingsStore.subscribe(sync);
    useOnlineProviderAccountStore.subscribe(sync);

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('pagehide', flush);
};
