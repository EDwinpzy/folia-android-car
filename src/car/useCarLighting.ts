import { useEffect, useState } from 'react';
import type { CarPlayerLook } from '../types/carPlayerLook';
import { resolveCarLighting } from './carLighting';

// Re-evaluate automatic lighting when the system changes or the next local minute begins.
const localClock = () => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

export const useCarLighting = (enabled: boolean, look: CarPlayerLook) => {
    const [systemLight, setSystemLight] = useState<boolean | null>(null);
    const [time, setTime] = useState(localClock);
    useEffect(() => {
        if (!enabled || look.lighting !== 'system') return undefined;
        const light = window.matchMedia('(prefers-color-scheme: light)');
        const dark = window.matchMedia('(prefers-color-scheme: dark)');
        const refresh = () => setSystemLight(light.matches ? true : dark.matches ? false : null);
        refresh();
        light.addEventListener('change', refresh);
        dark.addEventListener('change', refresh);
        return () => {
            light.removeEventListener('change', refresh);
            dark.removeEventListener('change', refresh);
        };
    }, [enabled, look.lighting]);

    useEffect(() => {
        if (!enabled || look.lighting !== 'schedule') return undefined;
        let timer: number;
        const refresh = () => {
            window.clearTimeout(timer);
            setTime(localClock());
            timer = window.setTimeout(refresh, 60_000 - Date.now() % 60_000);
        };
        refresh();
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('focus', refresh);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('focus', refresh);
        };
    }, [enabled, look.lighting]);

    return enabled ? resolveCarLighting(look, systemLight, time) : undefined;
};
