import { create } from 'zustand';
import { getStoredBoolean, setStoredBoolean } from './storagePrimitives';

const CAR_AUTO_UPDATE_STORAGE_KEY = 'folia_car_auto_update';

// Automatic GitHub update check and download are enabled by default for car builds.
export const useCarUpdateSettingsStore = create<{
    autoUpdate: boolean;
    setAutoUpdate: (enabled: boolean) => void;
}>(set => ({
    autoUpdate: getStoredBoolean(CAR_AUTO_UPDATE_STORAGE_KEY, true),
    setAutoUpdate: enabled => {
        setStoredBoolean(CAR_AUTO_UPDATE_STORAGE_KEY, enabled);
        set({ autoUpdate: enabled });
    },
}));
