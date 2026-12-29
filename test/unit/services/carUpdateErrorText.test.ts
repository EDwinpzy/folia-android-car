import { describe, expect, it } from 'vitest';
import { formatCarUpdateError } from '../../../src/services/carUpdateErrorText';

const enMessages: Record<string, string> = {
    'tv.car.updateErrTimeout': 'timeout-en',
    'tv.car.updateErrDownloadTimeout': 'download-timeout-en',
    'tv.car.updateErrSignature': 'signature-en',
    'tv.car.updateErrGeneric': 'generic-en',
    'tv.car.updateFailed': 'fallback-en',
};
const t = (key: string) => enMessages[key] ?? key;

describe('formatCarUpdateError', () => {
    it('localizes known native error codes instead of raw Java messages', () => {
        expect(formatCarUpdateError({ error: 'Read timed out', errorCode: 'timeout' }, t)).toBe('timeout-en');
        expect(formatCarUpdateError({ error: 'Read timed out', errorCode: 'download_timeout' }, t)).toBe('download-timeout-en');
        expect(formatCarUpdateError({ error: 'signature_mismatch', errorCode: 'signature_mismatch' }, t)).toBe('signature-en');
    });

    it('converts legacy raw timeout strings and falls back for unknown codes', () => {
        expect(formatCarUpdateError({ error: 'Read timed out' }, t)).toBe('timeout-en');
        expect(formatCarUpdateError({ error: 'custom failure', errorCode: 'unknown' }, t)).toBe('generic-en');
        expect(formatCarUpdateError({ error: 'network drop' }, t)).toBe('generic-en');
        expect(formatCarUpdateError({ error: '' }, t)).toBe('generic-en');
    });
});
