// src/tv/hooks/useTvAudioTransport.ts

import { openCarNativeAudio, type CarNativeAudioOptions } from '../../car/carNativeAudio';
import { MediaShim } from '../../services/mediaShim';
import { useMotionValue } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TvPlaybackStatus } from '../model/tvTypes';

const TV_CLOCK_FRAME_MS = 1000 / 30;

const readMediaError = (audio: HTMLAudioElement): MediaError | null => audio.error;

export type TvAudioTransport = {
    nativeMedia?: MediaShim | null;
    nativePlayPending?: boolean;
    audioRef: React.RefObject<HTMLAudioElement | null>;
    currentTime: ReturnType<typeof useMotionValue<number>>;
    positionRevision: number;
    status: TvPlaybackStatus;
    duration: number;
    hasSource: boolean;
    loadSource: (audioSrc: string, autoPlay: boolean, initialTime?: number, carNative?: CarNativeAudioOptions) => void;
    resume: () => Promise<boolean>;
    pause: () => void;
    seekBy: (deltaSeconds: number) => void;
    seekTo: (seconds: number) => void;
    reset: () => void;
    fail: () => void;
};

/**
 * Owns the one audio element TV playback uses. Position reaches the lyric canvas and the control
 * clock through a MotionValue at 30fps; React only hears about transport state changes.
 */
export const useTvAudioTransport = ({
    onEnded,
    onError,
}: {
    onEnded: () => void;
    onError: (error: MediaError | null) => void;
}): TvAudioTransport => {
    const nativeAudio = useRef<ReturnType<typeof openCarNativeAudio>>(null);
    const media = useRef<MediaShim | null>(null);
    const [nativeMedia, setNativeMedia] = useState<MediaShim | null>(null);
    const [nativePlayPending, setNativePlayPending] = useState(false);
    const disposeNative = useCallback(() => {
        nativeAudio.current?.dispose();
        nativeAudio.current = null;
        media.current?.reset();
        media.current = null;
    }, []);
    useEffect(() => disposeNative, [disposeNative]);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const currentTime = useMotionValue(0);
    const [status, setStatus] = useState<TvPlaybackStatus>('idle');
    const [duration, setDuration] = useState(0);
    const [sourceRevision, setSourceRevision] = useState(0);
    const [positionRevision, setPositionRevision] = useState(0);
    const endedRef = useRef(onEnded);
    const errorRef = useRef(onError);
    const hasMediaErrorRef = useRef(false);
    const loadIdRef = useRef(0);
    endedRef.current = onEnded;
    errorRef.current = onError;

    const reset = useCallback(() => {
        disposeNative();
        setNativeMedia(null);
        setNativePlayPending(false);
        loadIdRef.current += 1;
        hasMediaErrorRef.current = false;
        const audio = audioRef.current;
        if (audio) {
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
        }
        setStatus('idle');
        setDuration(0);
        setSourceRevision(0);
        currentTime.set(0);
    }, [currentTime, disposeNative]);

    const fail = useCallback(() => {
        disposeNative();
        setNativeMedia(null);
        setNativePlayPending(false);
        hasMediaErrorRef.current = true;
        audioRef.current?.pause();
        setStatus('error');
    }, [disposeNative]);

    const loadWebSource = useCallback((audioSrc: string, autoPlay: boolean, initialTime = 0) => {
        const audio = audioRef.current;
        if (!audio) return;
        const currentLoadId = loadIdRef.current + 1;
        loadIdRef.current = currentLoadId;
        hasMediaErrorRef.current = false;
        setStatus('loading');
        currentTime.set(initialTime);
        audio.src = audioSrc;
        audio.load();
        setSourceRevision(revision => revision + 1);
        if (!autoPlay) {
            setStatus('paused');
            return;
        }
        void audio.play().catch(() => {
            if (loadIdRef.current !== currentLoadId) return;
            if (hasMediaErrorRef.current || audio.error) {
                hasMediaErrorRef.current = true;
                setStatus('error');
                errorRef.current(audio.error ?? null);
                return;
            }
            setStatus('paused');
        });
    }, [currentTime]);

    const loadSource = useCallback((audioSrc: string, autoPlay: boolean, initialTime = 0,
        carNative?: CarNativeAudioOptions) => {
        if (!carNative) {
            loadWebSource(audioSrc, autoPlay, initialTime);
            return;
        }
        const observed = new MediaShim('car-native:', () => currentTime.get());
        observed.beginTrack(carNative.songKey);
        const session = openCarNativeAudio(audioSrc, carNative.songKey, autoPlay, initialTime, snapshot => {
            if (snapshot.position !== undefined) {
                currentTime.set(snapshot.position);
                carNative.onPosition(snapshot.state === 'ended' ? 0 : snapshot.position);
            }
            if (snapshot.duration !== undefined) {
                setDuration(snapshot.duration);
                observed.setDuration(snapshot.duration);
            }
            setNativePlayPending(snapshot.state !== 'playing' && snapshot.state !== 'ended' && snapshot.playWhenReady === true);
            if (snapshot.state === 'playing' && observed.paused) observed.markPlaying();
            if (snapshot.state !== 'playing' && !observed.paused) observed.markPaused();
            if (snapshot.state === 'ended') {
                setStatus('paused');
                endedRef.current();
            } else if (snapshot.state && snapshot.state !== 'error') {
                setStatus(snapshot.state);
            }
        }, (position, play) => {
            disposeNative();
            setNativeMedia(null);
            setNativePlayPending(false);
            if (carNative.onDisconnected) carNative.onDisconnected(position, play);
            else loadWebSource(audioSrc, play, position);
        }, carNative.onWeakNetworkStall, carNative.existingRequest);
        if (!session && carNative.onDisconnected) carNative.onDisconnected(initialTime, autoPlay);
        else if (!session) loadWebSource(audioSrc, autoPlay, initialTime);
        else {
            nativeAudio.current = session;
            media.current = observed;
            setNativeMedia(observed);
            setNativePlayPending(autoPlay);
            setStatus('loading');
            setSourceRevision(revision => revision + 1);
        }
    }, [currentTime, disposeNative, loadWebSource]);

    const pause = useCallback(() => {
        nativeAudio.current?.pause();
        media.current?.markPaused();
        setNativePlayPending(false);
        audioRef.current?.pause();
        setStatus(current => (
            current === 'error' || current === 'idle' || hasMediaErrorRef.current ? current : 'paused'
        ));
    }, []);

    const resume = useCallback(async (): Promise<boolean> => {
        if (nativeAudio.current) {
            nativeAudio.current.play();
            setNativePlayPending(true);
            return true;
        }
        const audio = audioRef.current;
        if (!audio?.src) return false;
        if (audio.error) {
            hasMediaErrorRef.current = true;
            setStatus('error');
            errorRef.current(audio.error);
            return false;
        }
        try {
            await audio.play();
            return true;
        } catch {
            const mediaError = readMediaError(audio);
            if (hasMediaErrorRef.current || mediaError) {
                hasMediaErrorRef.current = true;
                setStatus('error');
                errorRef.current(mediaError);
            } else {
                setStatus('paused');
            }
            return false;
        }
    }, []);

    const seekBy = useCallback((deltaSeconds: number) => {
        if (nativeAudio.current) {
            const nextTime = Math.max(0, Math.min(duration || Infinity, currentTime.get() + deltaSeconds));
            nativeAudio.current.seekTo(nextTime);
            currentTime.set(nextTime);
            return;
        }
        const audio = audioRef.current;
        if (!audio) return;
        const max = Number.isFinite(audio.duration) ? audio.duration : duration;
        const nextTime = Math.max(0, Math.min(max || Number.POSITIVE_INFINITY, audio.currentTime + deltaSeconds));
        audio.currentTime = nextTime;
        currentTime.set(nextTime);
    }, [currentTime, duration]);

    const seekTo = useCallback((seconds: number) => {
        if (!Number.isFinite(seconds)) return;
        if (nativeAudio.current) {
            const nextTime = Math.max(0, Math.min(duration || Infinity, seconds));
            nativeAudio.current.seekTo(nextTime);
            currentTime.set(nextTime);
            return;
        }
        const audio = audioRef.current;
        if (!audio || !Number.isFinite(seconds)) return;
        const max = Number.isFinite(audio.duration) ? audio.duration : duration;
        const nextTime = Math.max(0, Math.min(max || Number.POSITIVE_INFINITY, seconds));
        audio.currentTime = nextTime;
        currentTime.set(nextTime);
        if (audio.readyState === 0) setPositionRevision(revision => revision + 1);
    }, [currentTime, duration]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return undefined;

        const handleMetadata = () => {
            const nextDuration = Number.isFinite(audio.duration) ? audio.duration : 0;
            setDuration(nextDuration);
        };
        const handlePlaying = () => setStatus('playing');
        const handlePause = () => {
            if (!audio.ended && !hasMediaErrorRef.current) {
                setStatus(current => (current === 'loading' || current === 'error' ? current : 'paused'));
            }
        };
        const handleEnded = () => {
            setStatus('paused');
            endedRef.current();
        };
        const handleError = () => {
            if (!audio.currentSrc && !audio.getAttribute('src')) return;
            hasMediaErrorRef.current = true;
            setStatus('error');
            errorRef.current(audio.error ?? null);
        };
        const handleSeeked = () => {
            currentTime.set(audio.currentTime);
            setPositionRevision(revision => revision + 1);
        };

        audio.addEventListener('loadedmetadata', handleMetadata);
        audio.addEventListener('durationchange', handleMetadata);
        audio.addEventListener('playing', handlePlaying);
        audio.addEventListener('pause', handlePause);
        audio.addEventListener('ended', handleEnded);
        audio.addEventListener('error', handleError);
        audio.addEventListener('seeked', handleSeeked);
        return () => {
            audio.removeEventListener('loadedmetadata', handleMetadata);
            audio.removeEventListener('durationchange', handleMetadata);
            audio.removeEventListener('playing', handlePlaying);
            audio.removeEventListener('pause', handlePause);
            audio.removeEventListener('ended', handleEnded);
            audio.removeEventListener('error', handleError);
            audio.removeEventListener('seeked', handleSeeked);
        };
    }, [currentTime]);

    useEffect(() => {
        if (status !== 'playing' || nativeAudio.current) return undefined;
        let frame = 0;
        let lastFrameAt = 0;

        const tick = (now: number) => {
            const audio = audioRef.current;
            if (!audio) return;
            if (now - lastFrameAt >= TV_CLOCK_FRAME_MS) {
                lastFrameAt = now;
                currentTime.set(audio.currentTime);
            }
            frame = window.requestAnimationFrame(tick);
        };

        frame = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(frame);
    }, [currentTime, status, sourceRevision]);

    return {
        nativeMedia,
        nativePlayPending,
        audioRef,
        currentTime,
        positionRevision,
        status,
        duration,
        hasSource: sourceRevision > 0,
        loadSource,
        resume,
        pause,
        seekBy,
        seekTo,
        reset,
        fail,
    };
};
