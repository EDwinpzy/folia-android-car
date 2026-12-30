// src/car/carPerformance.ts
// Automatic performance tiering for car head units; manual preference is retired.

import { removeStoredKey } from '../stores/storagePrimitives';

export type CarPerformanceTier = 'high' | 'balanced' | 'eco';

export const CAR_PERFORMANCE_TIER_KEY = 'folia_car_performance_tier';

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

export const resolveCarPerformanceTier = (): CarPerformanceTier => detectCarHardwareTier();

export const getCarTargetFps = (tier: CarPerformanceTier = resolveCarPerformanceTier()): number => {
    if (tier === 'high') return 60;
    if (tier === 'eco') return 15;
    return 30;
};

export const applyCarPerformanceAttribute = (tier: CarPerformanceTier = resolveCarPerformanceTier()): void => {
    if (typeof document === 'undefined') return;
    removeStoredKey(CAR_PERFORMANCE_TIER_KEY);
    document.documentElement.dataset.carPerf = tier;
};
