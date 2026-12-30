import type { RefObject } from 'react';
import type { SongResult } from '../../../../types';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { getObservedMedia, type ObservedMedia } from '../../../../services/hifi/hifiMediaShim';
import {
    LISTENING_SECONDS_AT_MOST,
    RECENT_PLAY_SECONDS,
    USUAL_SONG_SECONDS,
    useMediaRecentPlaysRecorder,
    whenHeard,
} from './recentPlaysMediaRecorder';

// src/components/app/home/explore/useRecentPlaysRecorder.ts
// Writes Folia's own record of the songs played here (recentPlays.ts). A song (of an online
// platform, a local file or a Navidrome server; not another app's on the stage) is reported in two ways, by how much of it has really sounded: as played after a few
// seconds, and as listened to after half of it (four minutes of a long one). Each further length
// of it that sounds after that is one more listening: a song on repeat, or taken back to its
// start, is listened to again without ever being another song.

export { LISTENING_SECONDS_AT_MOST, RECENT_PLAY_SECONDS, USUAL_SONG_SECONDS, whenHeard };

type UseRecentPlaysRecorderParams = {
    audioRef: RefObject<HTMLAudioElement | null>;
    currentSong: SongResult | null;
    observedMedia?: ObservedMedia | null;
    /** Changes when automix hands playback to the other deck, so the listener follows it. */
    activeDeck: string;
};

export const useRecentPlaysRecorder = ({ audioRef, currentSong, activeDeck, observedMedia }: UseRecentPlaysRecorderParams): void => {
    // On the HiFi route the song sounds through mpv, and its position is the HiFi media shim's.
    const playbackRoute = usePlaybackStore(state => state.playbackRoute);
    useMediaRecentPlaysRecorder({
        audioRef,
        currentSong,
        activeDeck,
        observedMedia,
        rebindKey: playbackRoute,
        resolveMedia: getObservedMedia,
    });
};
