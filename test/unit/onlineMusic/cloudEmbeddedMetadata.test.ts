import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SongResult } from '../../../src/types';

const cacheStore = new Map<string, unknown>();

vi.mock('../../../src/services/db', () => ({
    getFromCache: vi.fn(async (key: string) => (cacheStore.has(key) ? cacheStore.get(key) : null)),
    saveToCache: vi.fn(async (key: string, value: unknown) => {
        cacheStore.set(key, value);
    }),
}));

import {
    applyCloudEmbeddedCover,
    extractEmbeddedMetadataFromBytes,
    fetchAudioHeaderBytes,
    getCloudEmbeddedCacheKey,
    hydrateCloudSongsFromCache,
    hydrateCloudSongsInBackground,
    probeCloudEmbeddedMetadata,
    readId3v2HeaderSize,
    resetCloudEmbeddedMetadataRuntime,
} from '../../../src/services/onlineMusic/cloudEmbeddedMetadata';

const encodeSynchsafe = (value: number): [number, number, number, number] => [
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
];

const buildId3v23Frame = (frameId: string, payload: Uint8Array): Uint8Array => {
    const header = new Uint8Array(10);
    for (let index = 0; index < 4; index += 1) {
        header[index] = frameId.charCodeAt(index);
    }
    const size = payload.length;
    header[4] = (size >>> 24) & 0xff;
    header[5] = (size >>> 16) & 0xff;
    header[6] = (size >>> 8) & 0xff;
    header[7] = size & 0xff;
    const frame = new Uint8Array(10 + payload.length);
    frame.set(header, 0);
    frame.set(payload, 10);
    return frame;
};

const buildSyntheticMp3WithId3 = ({
    jpegBytes,
    lyricsText,
    paddingBytes = 0,
}: {
    jpegBytes?: Uint8Array;
    lyricsText?: string;
    paddingBytes?: number;
}): Uint8Array<ArrayBuffer> => {
    const encoder = new TextEncoder();
    const frames: Uint8Array[] = [];

    if (jpegBytes) {
        const mimeBytes = encoder.encode('image/jpeg');
        const payload = new Uint8Array(1 + mimeBytes.length + 1 + 1 + 1 + jpegBytes.length);
        let cursor = 0;
        payload[cursor++] = 0x00; // ISO-8859-1 encoding
        payload.set(mimeBytes, cursor);
        cursor += mimeBytes.length;
        payload[cursor++] = 0x00; // MIME null terminator
        payload[cursor++] = 0x03; // Cover (front)
        payload[cursor++] = 0x00; // empty description terminator
        payload.set(jpegBytes, cursor);
        frames.push(buildId3v23Frame('APIC', payload));
    }

    if (lyricsText) {
        const textBytes = encoder.encode(lyricsText);
        const payload = new Uint8Array(1 + 3 + 1 + textBytes.length);
        let cursor = 0;
        payload[cursor++] = 0x03; // UTF-8 encoding
        payload[cursor++] = 'z'.charCodeAt(0);
        payload[cursor++] = 'h'.charCodeAt(0);
        payload[cursor++] = 'o'.charCodeAt(0);
        payload[cursor++] = 0x00; // empty descriptor terminator
        payload.set(textBytes, cursor);
        frames.push(buildId3v23Frame('USLT', payload));
    }

    const framesTotal = frames.reduce((sum, frame) => sum + frame.length, 0) + paddingBytes;
    const id3Header = new Uint8Array(10);
    id3Header[0] = 0x49; // I
    id3Header[1] = 0x44; // D
    id3Header[2] = 0x33; // 3
    id3Header[3] = 0x03; // ID3v2.3
    id3Header[4] = 0x00;
    id3Header[5] = 0x00;
    id3Header.set(encodeSynchsafe(framesTotal), 6);

    // Minimal MPEG1 Layer III frame sync header after the ID3 tag.
    const mpegFrame = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const output = new Uint8Array(10 + framesTotal + mpegFrame.length);
    output.set(id3Header, 0);
    let offset = 10;
    for (const frame of frames) {
        output.set(frame, offset);
        offset += frame.length;
    }
    output.set(mpegFrame, 10 + framesTotal);
    return output;
};

const makeCloudSong = (hash: string, coverUrl = ''): SongResult => ({
    id: `cloud-${hash}`,
    name: '精选音乐合集.mp3',
    artists: [{ id: 'artist-1', name: '断舍离' }],
    album: { id: 'album-1', name: '', coverUrl },
    duration: 2520,
    kgHash: hash,
    sourceRef: {
        kind: 'online',
        providerId: 'online-demo',
        mediaId: hash,
        variant: 'cloud',
    },
} as unknown as SongResult);

describe('cloudEmbeddedMetadata', () => {
    beforeEach(() => {
        cacheStore.clear();
        resetCloudEmbeddedMetadataRuntime();
    });

    it('calculates ID3v2 header size including synchsafe payload and optional footer', () => {
        const header = new Uint8Array(10);
        header[0] = 0x49;
        header[1] = 0x44;
        header[2] = 0x33;
        header[3] = 0x03;
        header.set(encodeSynchsafe(12345), 6);
        expect(readId3v2HeaderSize(header)).toBe(10 + 12345);

        const withFooter = new Uint8Array(header);
        withFooter[5] = 0x10;
        expect(readId3v2HeaderSize(withFooter)).toBe(10 + 12345 + 10);

        expect(readId3v2HeaderSize(new Uint8Array([0xff, 0xfb, 0x90, 0x00]))).toBeNull();
    });

    it('extracts embedded APIC cover and USLT LRC lyrics from ID3v2.3 MP3 bytes', async () => {
        const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
        const lrc = '[00:00.00]第一首\n[03:12.50]第二首';
        const mp3Bytes = buildSyntheticMp3WithId3({ jpegBytes: fakeJpeg, lyricsText: lrc });

        const extracted = await extractEmbeddedMetadataFromBytes(mp3Bytes, 'audio/mpeg');

        expect(extracted.coverDataUrl).toBe(`data:image/jpeg;base64,${Buffer.from(fakeJpeg).toString('base64')}`);
        expect(extracted.lyricsText).toBe(lrc);
    });

    it('expands Range fetch when ID3v2 header is larger than initial 256 KB window', async () => {
        const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
        const lrc = '[00:00.00]开场曲';
        const fullMp3 = buildSyntheticMp3WithId3({
            jpegBytes: fakeJpeg,
            lyricsText: lrc,
            paddingBytes: 300_000,
        });

        const requestedRanges: string[] = [];
        const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
            const rangeHeader = (init?.headers as Record<string, string> | undefined)?.Range ?? '';
            requestedRanges.push(rangeHeader);
            const match = /^bytes=(\d+)-(\d+)$/.exec(rangeHeader);
            expect(match).not.toBeNull();
            const start = Number(match![1]);
            const end = Math.min(fullMp3.length - 1, Number(match![2]));
            return new Response(new Blob([fullMp3.slice(start, end + 1)]), {
                status: 206,
                headers: { 'content-type': 'audio/mpeg' },
            });
        }) as unknown as typeof fetch;

        const { bytes, mimeType } = await fetchAudioHeaderBytes('https://cdn.example.com/mix.mp3', {
            fetchImpl: mockFetch,
        });
        expect(requestedRanges).toHaveLength(2);
        expect(requestedRanges[0]).toBe('bytes=0-262143');
        expect(requestedRanges[1]).toMatch(/^bytes=262144-/);
        expect(mimeType).toBe('audio/mpeg');

        const extracted = await extractEmbeddedMetadataFromBytes(bytes, mimeType);
        expect(extracted.coverDataUrl).toContain('data:image/jpeg;base64,');
        expect(extracted.lyricsText).toBe(lrc);
    });

    it('deduplicates concurrent probes, persists to cache, and hydrates cloud songs', async () => {
        const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
        const lrc = '[00:00.00]合集第一段';
        const mp3Bytes = buildSyntheticMp3WithId3({ jpegBytes: fakeJpeg, lyricsText: lrc });
        const song = makeCloudSong('abc123');

        const mockFetch = vi.fn(async () => new Response(new Blob([mp3Bytes]), {
            status: 206,
            headers: { 'content-type': 'audio/mpeg' },
        })) as unknown as typeof fetch;

        const [first, second] = await Promise.all([
            probeCloudEmbeddedMetadata(song, 'https://cdn.example.com/a.mp3', { fetchImpl: mockFetch }),
            probeCloudEmbeddedMetadata(song, 'https://cdn.example.com/a.mp3', { fetchImpl: mockFetch }),
        ]);

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(first?.coverDataUrl).toContain('data:image/jpeg;base64,');
        expect(second?.lyricsText).toBe(lrc);

        const cacheKey = getCloudEmbeddedCacheKey(song);
        expect(cacheKey).toBe('cover_cloud_meta_online-demo_abc123');
        expect(cacheStore.has(cacheKey!)).toBe(true);

        // Clearing memory cache still hydrates from IndexedDB cache without network calls.
        resetCloudEmbeddedMetadataRuntime();
        const [hydrated] = await hydrateCloudSongsFromCache([song]);
        expect(hydrated.album.coverUrl).toBe(first?.coverDataUrl);
        expect(applyCloudEmbeddedCover(makeCloudSong('xyz', 'https://existing/cover.jpg'), first).album.coverUrl)
            .toBe('https://existing/cover.jpg');
    });

    it('hydrates coverless cloud tracks in background and skips already-covered tracks', async () => {
        const covered = makeCloudSong('has-cover', 'https://cdn.example.com/existing.jpg');
        const missing = makeCloudSong('missing-cover');
        const cacheKey = getCloudEmbeddedCacheKey(missing)!;
        cacheStore.set(cacheKey, {
            coverDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
            lyricsText: '[00:00.00]test',
            probedAt: Date.now(),
        });

        const resolveUrl = vi.fn(async () => 'https://cdn.example.com/should-not-be-called.mp3');
        const hydratedIds: string[] = [];

        await hydrateCloudSongsInBackground(
            [covered, missing],
            resolveUrl,
            song => hydratedIds.push(String(song.id)),
        );

        expect(resolveUrl).not.toHaveBeenCalled();
        expect(hydratedIds).toEqual(['cloud-missing-cover']);
    });
});
