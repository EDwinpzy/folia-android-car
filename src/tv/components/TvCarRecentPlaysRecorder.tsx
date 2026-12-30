import type { ObservedMedia } from '../../services/mediaShim';
import type { RefObject } from 'react';
import { useRecentPlaysRecorder } from '../../components/app/home/explore/useRecentPlaysRecorder';
import type { SongResult } from '../../types';

// src/tv/components/TvCarRecentPlaysRecorder.tsx
// Connects the car's TV playback deck to Folia's shared recent-play history.

export const TvCarRecentPlaysRecorder = ({
    audioRef,
    nativeMedia,
    currentSong,
}: {
    audioRef: RefObject<HTMLAudioElement | null>;
    currentSong: SongResult | null;
    nativeMedia?: ObservedMedia | null;
}) => {
    useRecentPlaysRecorder({
        audioRef,
        currentSong,
        activeDeck: 'car-audio',
        observedMedia: nativeMedia,
    });
    return null;
};
