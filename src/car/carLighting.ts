import { CAR_DAY_START, CAR_NIGHT_START, type CarPlayerLook } from '../types/carPlayerLook';

// Resolve scheduled lighting in the head unit's local time.
export const resolveCarLighting = (look: CarPlayerLook, systemLight: boolean | null, localTime: string) => {
    if (look.lighting === 'system') return systemLight === null ? undefined : systemLight ? 'day' : 'night';
    if (look.lighting === 'schedule') {
        const dayStart = look.dayStart ?? CAR_DAY_START;
        const nightStart = look.nightStart ?? CAR_NIGHT_START;
        const daylight = dayStart <= nightStart
            ? localTime >= dayStart && localTime < nightStart
            : localTime >= dayStart || localTime < nightStart;
        return daylight ? 'day' : 'night';
    }
    return look.lighting === 'preset' ? undefined : look.lighting;
};

export const adjustCarLightingTime = (time: string, delta: number): string => {
    const minutes = (Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + delta + 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};
