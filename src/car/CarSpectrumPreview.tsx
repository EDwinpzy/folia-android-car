import type { CSSProperties } from 'react';
import type { CarSpectrumStyle } from '../types/carPlayerLook';

// Lightweight animated thumbnails for the car spectrum style picker.
type PreviewStyle = 'preset' | CarSpectrumStyle;

const BAR_HEIGHTS = [38, 68, 94, 58, 34] as const;
const MIRROR_HEIGHTS = [42, 74, 56, 34] as const;
const WATERFALL_WIDTHS = [86, 68, 92, 60, 78] as const;
const MATRIX_LIT = new Set([0, 1, 3, 4, 6, 8, 9, 11, 13]);
const STACK_LEVELS = [2, 3, 1, 2] as const;
const SPARKS = [
    [18, 16, -80],
    [34, 34, -420],
    [48, 22, -230],
    [60, 42, -610],
    [72, 18, -330],
    [84, 36, -520],
] as const;

const delay = (index: number, step = -110): CSSProperties => ({
    animationDelay: `${index * step}ms`,
});

const Bars = ({ heights, className }: { heights: readonly number[]; className: string }) => (
    <span className={className} aria-hidden="true">
        {heights.map((height, index) => (
            <span key={index} style={{ height: `${height}%`, ...delay(index) }} />
        ))}
    </span>
);

const MirrorBars = () => (
    <span className="car-spectrum-mirror" aria-hidden="true">
        {MIRROR_HEIGHTS.map((height, index) => (
            <span key={index} className="car-spectrum-mirror-pair">
                <span style={{ height: `${height}%`, ...delay(index) }} />
                <span style={{ height: `${height * 0.72}%`, ...delay(index) }} />
            </span>
        ))}
    </span>
);

const Matrix = () => (
    <span className="car-spectrum-matrix" aria-hidden="true">
        {Array.from({ length: 15 }, (_, index) => (
            <span key={index} className={MATRIX_LIT.has(index) ? 'is-lit' : undefined} style={delay(index, -150)} />
        ))}
    </span>
);

const Waterfall = () => (
    <span className="car-spectrum-waterfall" aria-hidden="true">
        {WATERFALL_WIDTHS.map((width, index) => (
            <span key={index} style={{ width: `${width}%`, ...delay(index, -160) }} />
        ))}
    </span>
);

const Stacks = () => (
    <span className="car-spectrum-stacks" aria-hidden="true">
        {STACK_LEVELS.map((levels, column) => (
            <span key={column} className="car-spectrum-stack">
                {Array.from({ length: 3 }, (_, row) => (
                    row < levels
                        ? <span key={row} style={delay(column + row, -130)} />
                        : <span key={row} className="is-empty" />
                ))}
            </span>
        ))}
    </span>
);

const Sparks = () => (
    <span className="car-spectrum-sparks" aria-hidden="true">
        {SPARKS.map(([left, bottom, animationDelay], index) => (
            <span key={index} style={{ left: `${left}%`, bottom: `${bottom}%`, animationDelay: `${animationDelay}ms` }} />
        ))}
    </span>
);

export const CarSpectrumPreview = ({ spectrumStyle }: { spectrumStyle: PreviewStyle }) => (
    <span className="car-spectrum-thumb" data-style={spectrumStyle} aria-hidden="true">
        {spectrumStyle === 'preset' && <Bars heights={BAR_HEIGHTS} className="car-spectrum-bars" />}
        {spectrumStyle === 'off' && <span className="car-spectrum-off" />}
        {spectrumStyle === 'neon' && <Bars heights={BAR_HEIGHTS} className="car-spectrum-bars is-neon" />}
        {spectrumStyle === 'mirror' && <MirrorBars />}
        {spectrumStyle === 'matrix' && <Matrix />}
        {spectrumStyle === 'ribbon' && (
            <svg className="car-spectrum-svg" viewBox="0 0 120 72" fill="none" aria-hidden="true">
                <path className="car-spectrum-ribbon-primary" d="M8 46 C28 18 44 58 62 34 S94 22 112 42" />
                <path className="car-spectrum-ribbon-secondary" d="M8 52 C30 28 46 62 64 42 S94 30 112 48" />
            </svg>
        )}
        {spectrumStyle === 'waterfall' && <Waterfall />}
        {spectrumStyle === 'stacks' && <Stacks />}
        {spectrumStyle === 'terrain' && (
            <svg className="car-spectrum-svg" viewBox="0 0 120 72" fill="none" aria-hidden="true">
                <path className="car-spectrum-terrain-primary" d="M6 48 Q28 28 48 42 T88 42 T114 36" />
                <path className="car-spectrum-terrain-secondary" d="M6 56 Q32 38 54 51 T92 51 T114 46" />
                <path className="car-spectrum-terrain-faint" d="M6 64 Q32 50 58 60 T96 60 T114 56" />
            </svg>
        )}
        {spectrumStyle === 'arches' && (
            <svg className="car-spectrum-svg" viewBox="0 0 120 72" fill="none" aria-hidden="true">
                <path className="car-spectrum-arch-primary" d="M22 58 A38 38 0 0 1 98 58" />
                <path className="car-spectrum-arch-secondary" d="M38 58 A22 22 0 0 1 82 58" />
                <path className="car-spectrum-arch-faint" d="M50 58 A10 10 0 0 1 70 58" />
            </svg>
        )}
        {spectrumStyle === 'scope' && (
            <svg className="car-spectrum-svg" viewBox="0 0 120 72" fill="none" aria-hidden="true">
                <path className="car-spectrum-scope-primary" d="M2 38 Q14 18 26 38 T50 38 T74 38 T98 38 T122 38" />
                <path className="car-spectrum-scope-secondary" d="M2 44 Q18 28 34 42 T66 42 T98 42 T122 44" />
            </svg>
        )}
        {spectrumStyle === 'sparks' && <Sparks />}
    </span>
);
