import { create } from 'zustand';
import {
    getStoredBoolean,
    getStoredString,
    removeStoredKey,
    setStoredBoolean,
    setStoredString,
} from './storagePrimitives';

// Car-only startup resume and recommend-tab target preferences. Navigation audio follows the system.
const CAR_AUTO_RESUME_STORAGE_KEY = 'folia_car_auto_resume';
const CAR_RECOMMEND_TARGET_STORAGE_KEY = 'folia_car_recommend_target';
const CAR_LOUDNESS_BALANCE_STORAGE_KEY = 'folia_car_loudness_balance';
const CAR_NAV_AUDIO_MODE_STORAGE_KEY = 'folia_car_nav_audio_mode';

export type CarRecommendTarget = 'guess-you-like' | 'personal-fm' | 'daily' | 'personal-exclusive';

export const CAR_RECOMMEND_TARGETS: readonly CarRecommendTarget[] = [
    'guess-you-like',
    'personal-fm',
    'daily',
    'personal-exclusive',
];

const isCarRecommendTarget = (value: string): value is CarRecommendTarget => (
    CAR_RECOMMEND_TARGETS.some(target => target === value)
);

const readRecommendTarget = (): CarRecommendTarget => {
    const stored = getStoredString(CAR_RECOMMEND_TARGET_STORAGE_KEY, 'guess-you-like');
    return isCarRecommendTarget(stored) ? stored : 'guess-you-like';
};

export const useCarPlaybackSettingsStore = create<{
    autoResumeOnLaunch: boolean;
    recommendTarget: CarRecommendTarget;
    setAutoResumeOnLaunch: (enabled: boolean) => void;
    setRecommendTarget: (target: CarRecommendTarget) => void;
}>(set => ({
    autoResumeOnLaunch: getStoredBoolean(CAR_AUTO_RESUME_STORAGE_KEY, false),
    recommendTarget: readRecommendTarget(),
    setAutoResumeOnLaunch: enabled => {
        setStoredBoolean(CAR_AUTO_RESUME_STORAGE_KEY, enabled);
        set({ autoResumeOnLaunch: enabled });
    },
    setRecommendTarget: target => {
        setStoredString(CAR_RECOMMEND_TARGET_STORAGE_KEY, target);
        set({ recommendTarget: target });
    },
}));

export const clearRetiredCarAudioPreferences = (): void => {
    removeStoredKey(CAR_LOUDNESS_BALANCE_STORAGE_KEY);
    removeStoredKey(CAR_NAV_AUDIO_MODE_STORAGE_KEY);
};
