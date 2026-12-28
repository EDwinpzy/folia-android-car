import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

// Single-line text that truncates cleanly and smoothly scrolls when wider than its container.
export const TvOverflowText = ({
    text,
    as = 'strong',
    className,
}: {
    text: string;
    as?: 'strong' | 'small';
    className?: string;
}) => {
    const containerRef = useRef<HTMLElement>(null);
    const contentRef = useRef<HTMLSpanElement>(null);
    const [overflowPx, setOverflowPx] = useState(0);

    useLayoutEffect(() => {
        const container = containerRef.current;
        const content = contentRef.current;
        if (!container || !content) return undefined;

        const measure = () => {
            const delta = Math.ceil(content.scrollWidth - container.clientWidth);
            const next = delta > 2 ? delta : 0;
            setOverflowPx(prev => (prev === next ? prev : next));
        };

        measure();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(container);
        return () => observer.disconnect();
    }, [text]);

    const durationSeconds = overflowPx > 0
        ? Math.max(5.5, Math.min(18, 3.2 + overflowPx / 28))
        : 0;
    const style = overflowPx > 0
        ? ({
            '--tv-marquee-distance': `-${overflowPx}px`,
            '--tv-marquee-duration': `${durationSeconds.toFixed(2)}s`,
        } as CSSProperties)
        : undefined;
    const combinedClassName = [
        'tv-overflow-text',
        overflowPx > 0 ? 'is-overflowing' : '',
        className ?? '',
    ].filter(Boolean).join(' ');

    if (as === 'small') {
        return (
            <small ref={containerRef} className={combinedClassName} style={style} title={text}>
                <span ref={contentRef} className="tv-overflow-text-track">{text}</span>
            </small>
        );
    }

    return (
        <strong ref={containerRef} className={combinedClassName} style={style} title={text}>
            <span ref={contentRef} className="tv-overflow-text-track">{text}</span>
        </strong>
    );
};
