import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    applyCarPerformanceAttribute,
    CAR_PERFORMANCE_TIER_KEY,
    createCarFrameBudget,
    resolveCarPerformanceTier,
} from '../../../src/car/carPerformance';

afterEach(() => {
    vi.unstubAllGlobals();
    delete (globalThis as { document?: unknown }).document;
});

describe('automatic car performance tier', () => {
    it('always resolves from hardware and reduced-motion instead of the retired manual preference', () => {
        const values = new Map<string, string>([[CAR_PERFORMANCE_TIER_KEY, 'high']]);
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, value),
            removeItem: (key: string) => values.delete(key),
        });
        vi.stubGlobal('window', {
            matchMedia: () => ({ matches: false }),
        });
        vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 });
        expect(resolveCarPerformanceTier()).toBe('high');

        (window as unknown as { matchMedia: () => { matches: boolean } }).matchMedia = () => ({ matches: true });
        expect(resolveCarPerformanceTier()).toBe('eco');
    });

    it('clears the retired stored preference when applying the tier attribute', () => {
        const values = new Map<string, string>([[CAR_PERFORMANCE_TIER_KEY, 'balanced']]);
        const dataset: Record<string, string> = {};
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, value),
            removeItem: (key: string) => { values.delete(key); },
        });
        vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
        vi.stubGlobal('navigator', { hardwareConcurrency: 4, deviceMemory: 2 });
        (globalThis as { document?: unknown }).document = { documentElement: { dataset } };

        applyCarPerformanceAttribute();
        expect(values.has(CAR_PERFORMANCE_TIER_KEY)).toBe(false);
        expect(dataset.carPerf).toBe('eco');
    });
});

it('reduces drawing after sustained load and raises it only with enough headroom', () => {
    const budget = createCarFrameBudget(30);
    for (let frame = 0; frame < 3; frame++) budget.observe(16, 16);
    expect(budget.intervalMs).toBeCloseTo(1000 / 30);
    budget.observe(16, 16);
    expect(budget.intervalMs).toBeCloseTo(1000 / 15);
    for (let frame = 0; frame < 100; frame++) budget.observe(1, 50);
    expect(budget.intervalMs).toBeCloseTo(1000 / 15);
    for (let frame = 0; frame < 90; frame++) budget.observe(1, 16);
    expect(budget.intervalMs).toBeCloseTo(1000 / 30);
    expect(createCarFrameBudget(8).intervalMs).toBe(125);
});
