import type { ReplayGainInfo, SongResult } from '../types';
import type { AudioQualityPreference } from '../types/onlineMusic';
import { getPlaybackSourceRef } from '../utils/appPlaybackGuards';
import { toPlayableAudioUrl } from '../utils/appPlaybackHelpers';
import { omni } from './onlineMusic/omni';
import { hasCachedSongAudio } from './onlineMusic/resourceCache';
import { onlineFailureOf } from './onlineMusic/failure/onlineFailureCase';
import { noteOnlineRequestCooldown, onlineRequestCooldown } from './onlineMusic/failure/onlineRequestCooldown';

// Resolves a single song's prefetched audio URL without pulling in desktop playback or automix stores.

/** 预取到的音源：'CACHED_IN_DB' 表示媒体缓存里已有这首歌，否则是 provider 给的地址与它附带的 ReplayGain。 */
export interface PrefetchedAudioUrl {
    audioUrl: string;
    replayGain?: ReplayGainInfo;
}

/**
 * 预取一首歌的音源地址；拿不到时返回 null，调用方什么都不写。
 *
 * 平台要求稍后再试的冷却期内不请求（failure/onlineRequestCooldown.ts）；请求失败只在平台要求等时登记冷却，
 * 从不回写预取条目、可用性或缓存。每个 await 之后检查 signal：预取已被新的队列取代时，结果直接丢弃。
 */
export const resolvePrefetchAudioUrl = async (
    song: SongResult,
    audioQuality: AudioQualityPreference,
    signal: AbortSignal,
): Promise<PrefetchedAudioUrl | null> => {
    const sourceRef = getPlaybackSourceRef(song);
    const providerId = sourceRef.kind === 'online' ? sourceRef.providerId : undefined;
    const isAborted = () => signal.aborted;
    // The provider's own player fetches what it plays; there is no URL for this app to prefetch.
    if (omni.canPlayExternally(song)) return null;
    try {
        // A copy fetched at another level than the one asked for does not count: playback will
        // pass it over, so the song gets a URL here like one with no copy.
        const audioExists = await hasCachedSongAudio(song, providerId ? omni.resolveAudioQuality(providerId, audioQuality) : undefined);
        if (isAborted()) return null;
        if (audioExists) {
            console.log(`[Prefetch] Audio already cached for: ${song.name}`);
            return { audioUrl: 'CACHED_IN_DB' };
        }

        const cooldown = providerId ? onlineRequestCooldown(providerId, 'prefetch') : null;
        if (cooldown) {
            console.log(`[Prefetch] Skipping audio URL for ${song.name}: ${providerId} is cooling down (${Math.ceil(cooldown.remainingMs / 1000)}s left)`);
            return null;
        }

        const audioSource = await omni.getAudioSource(song, audioQuality);
        if (isAborted()) return null;
        const url = toPlayableAudioUrl(audioSource?.url);
        if (!url) return null;
        console.log(`[Prefetch] Got audio URL for: ${song.name} (quality: ${audioQuality})`);
        return { audioUrl: url, replayGain: audioSource?.replayGain };
    } catch (e) {
        console.warn(`[Prefetch] Failed to get audio URL for ${song.name}:`, e);
        // 只有平台要求稍后再试、或它的服务出了错才登记冷却；别的失败在这里什么都不留。
        noteOnlineRequestCooldown(onlineFailureOf({ operation: 'audio', providerId }, { error: e }));
        return null;
    }
};
