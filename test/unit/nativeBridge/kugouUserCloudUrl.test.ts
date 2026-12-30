import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleKGUserCloudUrl } from '@/nativeBridge/api/kugou.js';

// test/unit/nativeBridge/kugouUserCloudUrl.test.ts
// Verifies KuGou cloud-drive playback URL resolution uses the dedicated musicclound endpoint.

describe('handleKGUserCloudUrl', () => {
    beforeEach(() => {
        vi.stubGlobal('chrome', {
            storage: {
                local: {
                    get: vi.fn(async () => ({})),
                    set: vi.fn(async () => undefined),
                    remove: vi.fn(async () => undefined),
                },
            },
            cookies: {
                get: vi.fn(async () => null),
                getAll: vi.fn(async () => []),
                set: vi.fn(async () => undefined),
                remove: vi.fn(async () => undefined),
            },
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('calls query_musicclound_url with cloud signature and normalizes the returned URL', async () => {
        const fetchMock = vi.fn(async (_url: string | URL) => ({
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
                status: 1,
                url: ['https://cloud-cdn.kugou.com/private-track.mp3'],
            }),
        }));
        vi.stubGlobal('fetch', fetchMock);

        const result = await handleKGUserCloudUrl(
            { hash: 'ABCDEF123456', album_audio_id: 42, name: 'My Upload' },
            'userid=12345; token=tok-abc; dfid=df-1; mid=mid-1',
        );

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const requestedUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
        expect(requestedUrl.origin).toBe('https://gateway.kugou.com');
        expect(requestedUrl.pathname).toBe('/bsstrackercdngz/v2/query_musicclound_url');
        expect(requestedUrl.searchParams.get('hash')).toBe('abcdef123456');
        expect(requestedUrl.searchParams.get('bucket')).toBe('musicclound');
        expect(requestedUrl.searchParams.get('pid')).toBe('20026');
        expect(requestedUrl.searchParams.get('album_audio_id')).toBe('42');
        expect(requestedUrl.searchParams.get('name')).toBe('My Upload');
        expect(requestedUrl.searchParams.get('key')).toBe(
            createHash('md5')
                .update('musiccloundabcdef12345620026ebd1ac3134c880bda6a2194537843caa0162e2e7')
                .digest('hex'),
        );
        expect(requestedUrl.searchParams.get('signature')).toBeTruthy();
        expect(result.status).toBe(1);
        expect(result.error_code).toBe(0);
        expect(result.url).toBe('https://cloud-cdn.kugou.com/private-track.mp3');
        expect(result.play_url).toBe('https://cloud-cdn.kugou.com/private-track.mp3');
        expect(result.data?.play_url).toBe('https://cloud-cdn.kugou.com/private-track.mp3');
    });

    it('returns error 400 when hash is empty', async () => {
        const result = await handleKGUserCloudUrl({}, 'userid=12345; token=tok-abc');
        expect(result.status).toBe(0);
        expect(result.error_code).toBe(400);
    });
});
