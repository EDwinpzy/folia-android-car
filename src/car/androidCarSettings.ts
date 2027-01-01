// src/car/androidCarSettings.ts

export type DefaultMusicSettingsMode =
    | 'default-apps'
    | 'app-details'
    | 'settings'
    | 'unavailable'
    | 'none';

export type DefaultMusicSettingsResult = {
    opened: boolean;
    mode: DefaultMusicSettingsMode;
};

export const integrationKeys = ['recovery', 'keys', 'metadata', 'voice', 'boot', 'lyrics'] as const;
export type IntegrationKey = typeof integrationKeys[number];
export type CarIntegration = Record<IntegrationKey, boolean> & { report: string };

type AndroidCarSettingsPlugin = {
    consumeBootResume?: () => Promise<{ resume: boolean }>;
    getCarIntegration?: () => Promise<CarIntegration>;
    setCarIntegration?: (options: { key: string; enabled: boolean }) => Promise<CarIntegration>;
    collectCarMediaDiagnostics?: () => Promise<CarMediaDiagnosticsResult>;
    openDefaultMusicSettings?: () => Promise<{
        opened?: boolean;
        mode?: string;
    }>;
};

export type CarMediaDiagnosticsResult = {
    report: string;
    reportId: string;
    upload: 'uploaded' | 'failed' | 'unconfigured';
};

export const collectCarMediaDiagnostics = async (): Promise<CarMediaDiagnosticsResult | null> => {
    const plugin = readPlugin();
    if (!plugin?.collectCarMediaDiagnostics) return null;
    try {
        const result = await plugin.collectCarMediaDiagnostics();
        if (typeof result.report !== 'string' || typeof result.reportId !== 'string'
            || !['uploaded', 'failed', 'unconfigured'].includes(result.upload)) return null;
        return result;
    } catch {
        return null;
    }
};

const readPlugin = (): AndroidCarSettingsPlugin | null => {
    if (typeof window === 'undefined') return null;
    const capacitor = (window as unknown as {
        Capacitor?: {
            getPlatform?: () => string;
            Plugins?: { FoliaNative?: AndroidCarSettingsPlugin };
        };
    }).Capacitor;
    if (capacitor?.getPlatform?.() !== 'android') return null;
    return capacitor.Plugins?.FoliaNative ?? null;
};

/**
 * Opens the nearest system page for choosing a default music app. Android intentionally has no
 * API that can force this choice; the car UI must hand the final step to the user.
 */
export const openDefaultMusicPlayerSettings = async (): Promise<DefaultMusicSettingsResult> => {
    const plugin = readPlugin();
    if (!plugin?.openDefaultMusicSettings) {
        return { opened: false, mode: 'unavailable' };
    }
    try {
        const response = await plugin.openDefaultMusicSettings();
        const mode = response.mode;
        return {
            opened: response.opened === true,
            mode: mode === 'default-apps'
                || mode === 'app-details'
                || mode === 'settings'
                || mode === 'none'
                ? mode
                : 'none',
        };
    } catch {
        return { opened: false, mode: 'unavailable' };
    }
};

// Older hosts may lack either method. Only expose a complete native snapshot.
const readIntegration = async (change?: { key: IntegrationKey; enabled: boolean }): Promise<CarIntegration | null> => {
    try {
        const plugin = readPlugin();
        if (!plugin?.getCarIntegration || !plugin.setCarIntegration) return null;
        const result = await (change ? plugin.setCarIntegration(change) : plugin.getCarIntegration());
        if (typeof result.report !== 'string' || !integrationKeys.every(key => typeof result[key] === 'boolean')) {
            return null;
        }
        // The host supplies a redacted report. Also strip credential lines and URLs before display or copy.
        const report = result.report
            .replace(/^.*(?:token|authorization|cookie|password|secret|android[_ -]?id|imei|serial(?:number)?|vin)["']?\s*[:=].*$/gim, '[…]')
            .replace(/(?:https?|file|content):\/\/\S+/gi, '[…]')
            .trim();
        return { ...result, report };
    } catch {
        return null;
    }
};

export const getCarIntegration = () => readIntegration();
export const setCarIntegration = (change: { key: IntegrationKey; enabled: boolean }) => readIntegration(change);

export async function consumeBootResume(): Promise<boolean> {
    try {
        return (await readPlugin()?.consumeBootResume?.())?.resume === true;
    } catch {
        return false;
    }
}
