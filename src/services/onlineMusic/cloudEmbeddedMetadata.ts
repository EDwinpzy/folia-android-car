import { parseBuffer } from 'music-metadata';
import type { SongResult } from '../../types';
import { getFromCache, saveToCache } from '../db';
import { formatLrcTimestamp } from '../../utils/lyrics/lrcTimestamp';
import { errorFields } from '../../utils/errorText';

// Extracts and caches embedded ID3 cover art (APIC) and lyrics (USLT/SYLT) from cloud audio file headers.

export interface CloudEmbeddedMetadata {
    coverDataUrl: string | null;
    lyricsText: string | null;
    probedAt: number;
}

interface ParsedLyricLine {
    text?: string;
    timestamp?: number;
}

interface ParsedLyricTag {
    id?: string;
    value?: unknown;
    text?: string;
    syncText?: ParsedLyricLine[];
}

const CACHE_KEY_PREFIX = 'cover_cloud_meta_';
const INITIAL_RANGE_BYTES = 262_144;
const MAX_HEADER_BYTES = 4 * 1024 * 1024;
const RANGE_REQUEST_TIMEOUT_MS = 10_000;
const NEGATIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_MEMORY_ENTRIES = 200;
const BACKGROUND_CONCURRENCY = 2;
const LRC_TIMESTAMP_PATTERN = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/;

const memoryCache = new Map<string, CloudEmbeddedMetadata>();
const inflightProbes = new Map<string, Promise<CloudEmbeddedMetadata | null>>();

/** Reads the total byte length of a leading ID3v2 tag (header + payload + optional footer), or null if absent. */
export const readId3v2HeaderSize = (bytes: Uint8Array): number | null => {
    if (bytes.length < 10) return null;
    if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
    const majorVersion = bytes[3];
    if (majorVersion < 2 || majorVersion > 4) return null;
    if ((bytes[6] & 0x80) !== 0 || (bytes[7] & 0x80) !== 0 || (bytes[8] & 0x80) !== 0 || (bytes[9] & 0x80) !== 0) {
        return null;
    }
    const payloadSize = ((bytes[6] & 0x7f) << 21)
        | ((bytes[7] & 0x7f) << 14)
        | ((bytes[8] & 0x7f) << 7)
        | (bytes[9] & 0x7f);
    const hasFooter = (bytes[5] & 0x10) !== 0;
    return 10 + payloadSize + (hasFooter ? 10 : 0);
};

const bytesToBase64 = (bytes: Uint8Array): string => {
    const chunkSize = 0x8000;
    const parts: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
        parts.push(String.fromCharCode(...slice));
    }
    return btoa(parts.join(''));
};

const concatBytes = (first: Uint8Array, second: Uint8Array): Uint8Array => {
    const merged = new Uint8Array(first.length + second.length);
    merged.set(first, 0);
    merged.set(second, first.length);
    return merged;
};

const normalizeLyricText = (raw: string): string => raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();

const extractTextFromLyricTag = (tag: ParsedLyricTag | string | null | undefined): string => {
    if (!tag) return '';
    if (typeof tag === 'string') return normalizeLyricText(tag);
    if (typeof tag.text === 'string' && tag.text.trim()) {
        return normalizeLyricText(tag.text);
    }
    if (Array.isArray(tag.syncText) && tag.syncText.length > 0) {
        const lines = tag.syncText
            .map(entry => {
                const text = typeof entry?.text === 'string' ? entry.text.trim() : '';
                if (!text) return '';
                if (typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)) {
                    return `${formatLrcTimestamp(entry.timestamp)}${text}`;
                }
                return text;
            })
            .filter(Boolean);
        if (lines.length > 0) return normalizeLyricText(lines.join('\n'));
    }
    if (typeof tag.value === 'string' && tag.value.trim()) {
        return normalizeLyricText(tag.value);
    }
    if (tag.value && typeof tag.value === 'object') {
        return extractTextFromLyricTag(tag.value as ParsedLyricTag);
    }
    return '';
};

const pickBestLyricsText = (candidates: string[]): string | null => {
    const nonEmpty = candidates.map(normalizeLyricText).filter(Boolean);
    if (nonEmpty.length === 0) return null;
    const timed = nonEmpty.find(text => LRC_TIMESTAMP_PATTERN.test(text));
    return timed ?? nonEmpty[0];
};

const inferAudioMimeType = (url: string, contentType?: string | null): string => {
    const normalizedType = (contentType || '').split(';')[0].trim().toLowerCase();
    if (normalizedType.startsWith('audio/')) return normalizedType;
    const lowerUrl = url.toLowerCase();
    if (lowerUrl.includes('.flac')) return 'audio/flac';
    if (lowerUrl.includes('.m4a') || lowerUrl.includes('.mp4')) return 'audio/mp4';
    if (lowerUrl.includes('.ogg')) return 'audio/ogg';
    if (lowerUrl.includes('.wav')) return 'audio/wav';
    return 'audio/mpeg';
};

/** Parses embedded cover art and lyrics from raw audio header bytes using music-metadata. */
export const extractEmbeddedMetadataFromBytes = async (
    bytes: Uint8Array,
    mimeType = 'audio/mpeg',
): Promise<{ coverDataUrl: string | null; lyricsText: string | null }> => {
    if (!bytes.length) return { coverDataUrl: null, lyricsText: null };

    const parsed = await parseBuffer(bytes, { mimeType }, { skipPostHeaders: true });

    let coverDataUrl: string | null = null;
    const picture = parsed.common.picture?.[0];
    if (picture?.data && picture.data.length > 0) {
        const imageMime = picture.format && picture.format.includes('/') ? picture.format : 'image/jpeg';
        coverDataUrl = `data:${imageMime};base64,${bytesToBase64(picture.data)}`;
    }

    const lyricCandidates: string[] = [];
    for (const tag of (parsed.common.lyrics || []) as ParsedLyricTag[]) {
        const text = extractTextFromLyricTag(tag);
        if (text) lyricCandidates.push(text);
    }
    if (lyricCandidates.length === 0 && parsed.native) {
        for (const tagList of Object.values(parsed.native)) {
            for (const tag of (tagList as ParsedLyricTag[])) {
                const tagId = (tag.id || '').toLowerCase();
                if (tagId.includes('uslt') || tagId.includes('sylt') || tagId.includes('lyric')) {
                    const text = extractTextFromLyricTag(tag);
                    if (text) lyricCandidates.push(text);
                }
            }
        }
    }

    return {
        coverDataUrl,
        lyricsText: pickBestLyricsText(lyricCandidates),
    };
};

const readBoundedResponseBytes = async (
    response: Response,
    maxBytes: number,
): Promise<Uint8Array> => {
    const reader = response.body?.getReader?.();
    if (!reader) {
        const buffer = new Uint8Array(await response.arrayBuffer());
        return buffer.length > maxBytes ? buffer.subarray(0, maxBytes) : buffer;
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        while (total < maxBytes) {
            const { done, value } = await reader.read();
            if (done || !value) break;
            const remaining = maxBytes - total;
            if (value.length > remaining) {
                chunks.push(value.subarray(0, remaining));
                total += remaining;
                break;
            }
            chunks.push(value);
            total += value.length;
        }
    } finally {
        void reader.cancel().catch(() => undefined);
    }

    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
    }
    return output;
};

const fetchRangeChunk = async (
    url: string,
    startByte: number,
    endByte: number,
    signal?: AbortSignal,
    fetchImpl: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; status: number; contentType: string | null }> => {
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    if (signal) {
        if (signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }
        signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timeoutHandle = setTimeout(() => controller.abort(), RANGE_REQUEST_TIMEOUT_MS);

    try {
        const init = {
            method: 'GET',
            headers: {
                Range: `bytes=${startByte}-${endByte}`,
            },
            signal: controller.signal,
            foliaTimeoutMs: RANGE_REQUEST_TIMEOUT_MS,
        } as RequestInit;
        const response = await fetchImpl(url, init);
        if (!response.ok && response.status !== 206) {
            throw new Error(`Range request failed with status ${response.status}`);
        }
        const expectedMax = Math.min(MAX_HEADER_BYTES, Math.max(1, endByte - startByte + 1));
        const bytes = await readBoundedResponseBytes(response, expectedMax);
        return {
            bytes,
            status: response.status,
            contentType: response.headers.get('content-type'),
        };
    } finally {
        clearTimeout(timeoutHandle);
        if (signal) signal.removeEventListener('abort', onParentAbort);
    }
};

/** Fetches the audio file header via HTTP Range, expanding to the full ID3v2 size when needed. */
export const fetchAudioHeaderBytes = async (
    url: string,
    options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<{ bytes: Uint8Array; mimeType: string }> => {
    const fetchImpl = options?.fetchImpl ?? fetch;
    if (url.startsWith('blob:')) {
        const response = await fetchImpl(url, options?.signal ? { signal: options.signal } : undefined);
        if (!response.ok) throw new Error(`Blob fetch failed with status ${response.status}`);
        const blob = await response.blob();
        const mimeType = inferAudioMimeType(url, blob.type || response.headers.get('content-type'));
        const prefix = new Uint8Array(await blob.slice(0, 10).arrayBuffer());
        const id3Size = readId3v2HeaderSize(prefix);
        const targetLength = Math.min(
            blob.size,
            id3Size !== null ? Math.min(id3Size, MAX_HEADER_BYTES) : INITIAL_RANGE_BYTES,
        );
        const bytes = new Uint8Array(await blob.slice(0, targetLength).arrayBuffer());
        return { bytes, mimeType };
    }
    const firstChunk = await fetchRangeChunk(
        url,
        0,
        INITIAL_RANGE_BYTES - 1,
        options?.signal,
        fetchImpl,
    );
    const mimeType = inferAudioMimeType(url, firstChunk.contentType);
    const id3Size = readId3v2HeaderSize(firstChunk.bytes);
    if (
        firstChunk.status === 206
        && id3Size !== null
        && id3Size > firstChunk.bytes.length
        && id3Size <= MAX_HEADER_BYTES
    ) {
        const secondChunk = await fetchRangeChunk(
            url,
            firstChunk.bytes.length,
            id3Size - 1,
            options?.signal,
            fetchImpl,
        );
        return {
            bytes: concatBytes(firstChunk.bytes, secondChunk.bytes),
            mimeType,
        };
    }
    return {
        bytes: firstChunk.bytes,
        mimeType,
    };
};

export const isCloudVariantSong = (song: SongResult | null | undefined): boolean =>
    Boolean(song?.sourceRef?.kind === 'online' && song.sourceRef.variant === 'cloud');

/** Computes a stable cache key for a cloud track based on provider identity and file hash/id. */
export const getCloudEmbeddedCacheKey = (song: SongResult | null | undefined): string | null => {
    if (!song || !isCloudVariantSong(song)) return null;
    const providerId = song.sourceRef?.kind === 'online' ? song.sourceRef.providerId : 'online';
    const rawId = song.kgHash
        || (song.sourceRef?.kind === 'online' ? song.sourceRef.mediaId : '')
        || song.id;
    const normalizedId = String(rawId || '').trim().toLowerCase();
    if (!normalizedId) return null;
    return `${CACHE_KEY_PREFIX}${providerId}_${normalizedId}`;
};

const rememberInMemory = (cacheKey: string, metadata: CloudEmbeddedMetadata): void => {
    memoryCache.set(cacheKey, metadata);
    while (memoryCache.size > MAX_MEMORY_ENTRIES) {
        const oldestKey = memoryCache.keys().next().value;
        if (!oldestKey) break;
        memoryCache.delete(oldestKey);
    }
};

const isFreshCacheEntry = (entry: CloudEmbeddedMetadata): boolean => {
    if (entry.coverDataUrl || entry.lyricsText) return true;
    return Date.now() - entry.probedAt < NEGATIVE_CACHE_TTL_MS;
};

export const getCachedCloudEmbeddedMetadata = async (
    song: SongResult,
): Promise<CloudEmbeddedMetadata | null> => {
    const cacheKey = getCloudEmbeddedCacheKey(song);
    if (!cacheKey) return null;

    const inMemory = memoryCache.get(cacheKey);
    if (inMemory && isFreshCacheEntry(inMemory)) return inMemory;

    const persisted = await getFromCache<CloudEmbeddedMetadata>(cacheKey);
    if (persisted && isFreshCacheEntry(persisted)) {
        rememberInMemory(cacheKey, persisted);
        return persisted;
    }
    return null;
};

export const applyCloudEmbeddedCover = <T extends SongResult>(
    song: T,
    metadata: CloudEmbeddedMetadata | null | undefined,
): T => {
    const coverDataUrl = metadata?.coverDataUrl;
    if (!coverDataUrl || song.album?.coverUrl) return song;
    return {
        ...song,
        album: {
            ...(song.album ?? { id: song.id, name: '' }),
            coverUrl: coverDataUrl,
        },
    };
};

/** Hydrates cloud songs with any previously cached embedded covers without making network calls. */
export const hydrateCloudSongsFromCache = async <T extends SongResult>(songs: T[]): Promise<T[]> => {
    if (songs.length === 0) return songs;
    return Promise.all(songs.map(async song => {
        if (!isCloudVariantSong(song) || song.album?.coverUrl) return song;
        const cached = await getCachedCloudEmbeddedMetadata(song);
        return applyCloudEmbeddedCover(song, cached);
    }));
};

/** Probes a cloud audio URL for embedded ID3 cover art and lyrics, deduplicating concurrent calls. */
export const probeCloudEmbeddedMetadata = async (
    song: SongResult,
    audioUrl: string,
    options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<CloudEmbeddedMetadata | null> => {
    const cacheKey = getCloudEmbeddedCacheKey(song);
    if (!cacheKey || !audioUrl) return null;

    const cached = await getCachedCloudEmbeddedMetadata(song);
    if (cached) return cached;

    const existing = inflightProbes.get(cacheKey);
    if (existing) return existing;

    const probePromise = (async (): Promise<CloudEmbeddedMetadata | null> => {
        try {
            const { bytes, mimeType } = await fetchAudioHeaderBytes(audioUrl, options);
            const extracted = await extractEmbeddedMetadataFromBytes(bytes, mimeType);
            const result: CloudEmbeddedMetadata = {
                coverDataUrl: extracted.coverDataUrl,
                lyricsText: extracted.lyricsText,
                probedAt: Date.now(),
            };
            rememberInMemory(cacheKey, result);
            await saveToCache(cacheKey, result);
            return result;
        } catch (error) {
            if ((error as { name?: string })?.name !== 'AbortError') {
                console.warn('[CloudEmbeddedMetadata] Header probe failed', {
                    songId: song.id,
                    ...errorFields(error),
                });
            }
            return null;
        } finally {
            inflightProbes.delete(cacheKey);
        }
    })();

    inflightProbes.set(cacheKey, probePromise);
    return probePromise;
};

/** Lazily probes coverless cloud tracks in bounded batches and notifies as each cover resolves. */
export const hydrateCloudSongsInBackground = async (
    songs: SongResult[],
    resolveAudioUrl: (song: SongResult) => Promise<string | null>,
    onSongHydrated: (song: SongResult, metadata: CloudEmbeddedMetadata) => void,
    signal?: AbortSignal,
): Promise<void> => {
    const candidates = songs.filter(song => isCloudVariantSong(song) && !song.album?.coverUrl);
    if (candidates.length === 0) return;

    let cursor = 0;
    const worker = async () => {
        while (cursor < candidates.length) {
            if (signal?.aborted) return;
            const song = candidates[cursor++];
            if (!song) break;

            const cached = await getCachedCloudEmbeddedMetadata(song);
            if (signal?.aborted) return;
            if (cached) {
                if (cached.coverDataUrl) onSongHydrated(song, cached);
                continue;
            }

            try {
                const audioUrl = await resolveAudioUrl(song);
                if (signal?.aborted || !audioUrl) continue;
                const probed = await probeCloudEmbeddedMetadata(song, audioUrl, { signal });
                if (signal?.aborted || !probed?.coverDataUrl) continue;
                onSongHydrated(song, probed);
            } catch (error) {
                if ((error as { name?: string })?.name === 'AbortError') return;
                console.warn('[CloudEmbeddedMetadata] Background hydration failed', {
                    songId: song.id,
                    ...errorFields(error),
                });
            }
        }
    };

    const workerCount = Math.min(BACKGROUND_CONCURRENCY, candidates.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
};

/** Clears in-memory probe state (intended for unit tests). */
export const resetCloudEmbeddedMetadataRuntime = (): void => {
    memoryCache.clear();
    inflightProbes.clear();
};
