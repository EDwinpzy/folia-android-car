import { create } from 'zustand';
import { getStoredBoolean, getStoredString, setStoredBoolean, setStoredString } from './storagePrimitives';

// Car-only startup resume and recommend-tab target preferences.
const CAR_AUTO_RESUME_STORAGE_KEY = 'folia_car_auto_resume';
const CAR_RECOMMEND_TARGET_STORAGE_KEY = 'folia_car_recommend_target';
const CAR_LOUDNESS_BALANCE_STORAGE_KEY = 'folia_car_loudness_balance';
const CAR_NAV_AUDIO_MODE_STORAGE_KEY = 'folia_car_nav_audio_mode';

export type CarRecommendTarget = 'guess-you-like' | 'personal-fm' | 'daily';
export type CarNavigationAudioMode = 'system' | 'duck' | 'pause';

export const CAR_RECOMMEND_TARGETS: readonly CarRecommendTarget[] = [
    'guess-you-like',
    'personal-fm',
    'daily',
];

export const CAR_NAVIGATION_AUDIO_MODES: readonly CarNavigationAudioMode[] = [
    'system',
    'duck',
    'pause',
];

const isCarRecommendTarget = (value: string): value is CarRecommendTarget => (
    value === 'guess-you-like' || value === 'personal-fm' || value === 'daily'
);

const isCarNavigationAudioMode = (value: string): value is CarNavigationAudioMode => (
    value === 'system' || value === 'duck' || value === 'pause'
);

const readRecommendTarget = (): CarRecommendTarget => {
    const stored = getStoredString(CAR_RECOMMEND_TARGET_STORAGE_KEY, 'guess-you-like');
    return isCarRecommendTarget(stored) ? stored : 'guess-you-like';
};

const readNavigationAudioMode = (): CarNavigationAudioMode => {
    const stored = getStoredString(CAR_NAV_AUDIO_MODE_STORAGE_KEY, 'system');
    return isCarNavigationAudioMode(stored) ? stored : 'system';
};

export const useCarPlaybackSettingsStore = create<{
    autoResumeOnLaunch: boolean;
    recommendTarget: CarRecommendTarget;
    loudnessBalanceEnabled: boolean;
    navigationAudioMode: CarNavigationAudioMode;
    setAutoResumeOnLaunch: (enabled: boolean) => void;
    setRecommendTarget: (target: CarRecommendTarget) => void;
    setLoudnessBalanceEnabled: (enabled: boolean) => void;
    setNavigationAudioMode: (mode: CarNavigationAudioMode) => void;
}>(set => ({
    autoResumeOnLaunch: getStoredBoolean(CAR_AUTO_RESUME_STORAGE_KEY, false),
    recommendTarget: readRecommendTarget(),
    loudnessBalanceEnabled: getStoredBoolean(CAR_LOUDNESS_BALANCE_STORAGE_KEY, false),
    navigationAudioMode: readNavigationAudioMode(),
    setAutoResumeOnLaunch: enabled => {
        setStoredBoolean(CAR_AUTO_RESUME_STORAGE_KEY, enabled);
        set({ autoResumeOnLaunch: enabled });
    },
    setRecommendTarget: target => {
        setStoredString(CAR_RECOMMEND_TARGET_STORAGE_KEY, target);
        set({ recommendTarget: target });
    },
    setLoudnessBalanceEnabled: enabled => {
        setStoredBoolean(CAR_LOUDNESS_BALANCE_STORAGE_KEY, enabled);
        set({ loudnessBalanceEnabled: enabled });
    },
    setNavigationAudioMode: mode => {
        setStoredString(CAR_NAV_AUDIO_MODE_STORAGE_KEY, mode);
        set({ navigationAudioMode: mode });
    },
}));
