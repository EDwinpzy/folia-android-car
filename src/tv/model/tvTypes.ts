// src/tv/model/tvTypes.ts

import type { OnlineFailure } from '../../services/onlineMusic/failure/onlineFailureCase';
import type { ObservedMedia } from '../../services/mediaShim';
import type { MotionValue } from 'framer-motion';
import type { RefObject } from 'react';
import type { CarQueueEdit } from '../../car/carQueueEdit';
import type {
    LyricData,
    SongResult,
    VisualizerBackgroundMode,
    VisualizerMode,
} from '../../types';
import type { PersonalFmLaunch } from '../../types/personalFm';

export type TvPage = 'home' | 'player';

export type TvOverlay =
    | 'controls'
    | 'effects'
    | 'queue'
    | 'collection'
    | 'search'
    | 'recommend-queue'
    | 'login'
    | 'exit';

export type TvPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export type TvPlayMode = 'list' | 'single' | 'shuffle';

export type TvPlayerModel = {
    editCarQueue?: (edit: CarQueueEdit) => void;
    audioRef: RefObject<HTMLAudioElement | null>;
    currentSong: SongResult | null;
    currentIndex: number;
    queue: SongResult[];
    lyrics: LyricData | null;
    status: TvPlaybackStatus;
    nativeMedia?: ObservedMedia | null;
    nativePlayPending?: boolean;
    recovering?: boolean;
    skipSeconds?: number;
    sourceFailure?: OnlineFailure;
    error: string | null;
    currentTime: MotionValue<number>;
    positionRevision: number;
    duration: number;
    visualizerMode: VisualizerMode;
    backgroundMode: VisualizerBackgroundMode;
    playMode: TvPlayMode;
    isLyricsLoading: boolean;
    queueRestored: boolean;
    readPlaybackRevision: () => number;
    isCurrentQueue: (source: SongResult[]) => boolean;
    syncExternalCarPlayback: (playing: boolean) => void;
    playQueue: (songs: SongResult[], startIndex?: number) => void;
    playPersonalFm: (songs: SongResult[], launch: PersonalFmLaunch, startIndex?: number) => void;
    prefetchPersonalFmBatch: () => void;
    playQueueItem: (index: number, expectedSongKey?: string) => void;
    togglePlayback: () => void;
    resumeCurrent: () => void;
    pause: () => void;
    next: () => void;
    previous: () => void;
    skipPrevious: () => void;
    cyclePlayMode: () => void;
    seekBy: (deltaSeconds: number) => void;
    seekTo: (seconds: number) => void;
    setVisualizerMode: (mode: VisualizerMode) => void;
    setBackgroundMode: (mode: VisualizerBackgroundMode) => void;
};
