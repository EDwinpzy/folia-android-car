// src/tv/components/TvSongCard.tsx

import { memo } from 'react';
import { Music2, Play } from 'lucide-react';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import type { SongResult } from '../../types';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../services/tvPlaybackSource';
import { TvOverflowText } from './TvOverflowText';

export const TvSongCard = memo(({
    song,
    focusKey,
    isCurrent = false,
    onActivate,
}: {
    song: SongResult;
    focusKey: string;
    isCurrent?: boolean;
    onActivate: (song: SongResult) => void;
}) => {
    const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.card);
    const artistLabel = getSongArtistLabel(song) || '—';

    return (
        <button
            type="button"
            className={`tv-media-card${isCurrent ? ' is-current' : ''}`}
            data-tv-focusable="true"
            data-tv-focus-key={focusKey}
            onClick={() => onActivate(song)}
        >
            <span className="tv-media-cover">
                {coverUrl ? (
                    <img src={coverUrl} alt="" loading="lazy" decoding="async" />
                ) : (
                    <span className="tv-cover-fallback"><Music2 size={38} /></span>
                )}
                {isCurrent && (
                    <span className="tv-playing-bars" aria-hidden="true">
                        <Play size={18} fill="currentColor" />
                    </span>
                )}
            </span>
            <span className="tv-media-copy">
                <TvOverflowText text={song.name} as="strong" />
                <TvOverflowText text={artistLabel} as="small" />
            </span>
        </button>
    );
});
