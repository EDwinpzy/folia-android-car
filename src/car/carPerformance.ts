// src/car/carPerformance.ts
// Dynamic performance tiering for car head units (auto / high / balanced / eco).

import { getStoredString, setStoredString } from '../stores/storagePrimitives';

export type CarPerformancePreference = 'auto' | 'high' | 'balanced' | 'eco';
export type CarPerformanceTier = 'high' | 'balanced' | 'eco';

export const CAR_PERFORMANCE_TIER_KEY = 'folia_car_performance_tier';
export const CAR_PERFORMANCE_CHANGE = 'folia-car-performance-change';
export const CAR_PERFORMANCE_PREFERENCES = ['auto', 'high', 'balanced', 'eco'] as const;

const VALID_PREFERENCES = new Set<CarPerformancePreference>(CAR_PERFORMANCE_PREFERENCES);

export const readCarPerformancePreference = (): CarPerformancePreference => {
    const raw = getStoredString(CAR_PERFORMANCE_TIER_KEY, 'auto');
    if (raw && VALID_PREFERENCES.has(raw as CarPerformancePreference)) {
        return raw as CarPerformancePreference;
    }
    return 'auto';
};

export const writeCarPerformancePreference = (preference: CarPerformancePreference): void => {
    setStoredString(CAR_PERFORMANCE_TIER_KEY, preference);
    applyCarPerformanceAttribute(resolveCarPerformanceTier(preference));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(CAR_PERFORMANCE_CHANGE));
};

export const detectCarHardwareTier = (): CarPerformanceTier => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'balanced';
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return 'eco';
    }
    const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 0;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const memoryGb = typeof memory === 'number' ? memory : 0;
    if ((cores > 0 && cores <= 4) || (memoryGb > 0 && memoryGb <= 4)) {
        return 'eco';
    }
    if (cores >= 8 && (memoryGb === 0 || memoryGb >= 8)) {
        return 'high';
    }
    return 'balanced';
};

export const resolveCarPerformanceTier = (
    preference: CarPerformancePreference = readCarPerformancePreference(),
): CarPerformanceTier => (
    preference === 'auto' ? detectCarHardwareTier() : preference
);

export const getCarTargetFps = (tier: CarPerformanceTier = resolveCarPerformanceTier()): number => {
    if (tier === 'high') return 60;
    if (tier === 'eco') return 15;
    return 30;
};

export const applyCarPerformanceAttribute = (tier: CarPerformanceTier = resolveCarPerformanceTier()): void => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.carPerf = tier;
};
