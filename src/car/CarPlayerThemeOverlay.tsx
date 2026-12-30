import { Check, ChevronLeft, ChevronRight, Circle, Clock, Monitor, Moon, Palette, Sparkles, Sun } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import {
    CAR_DAY_START, CAR_LIGHTING_MODES, CAR_NIGHT_START, CAR_PLAYER_COLORS, CAR_PLAYER_PRESETS, CAR_SPECTRUM_STYLES,
    parseCarLightingTime, type CarLightingMode, type CarPlayerPreset,
} from '../types/carPlayerLook';
import { TvOverlayCloseButton } from '../tv/components/TvOverlayCloseButton';
import { dismissTvOverlayOnBackdrop } from '../tv/components/tvOverlayDismiss';
import { useCarModalPresentation } from './carMotion';
import { adjustCarLightingTime } from './carLighting';
import { CarSpectrumPreview } from './CarSpectrumPreview';

const renderLightingGlyph = (mode: CarLightingMode) => {
    if (mode === 'day') return <Sun size={16} />;
    if (mode === 'night') return <Moon size={16} />;
    if (mode === 'system') return <Monitor size={16} />;
    if (mode === 'schedule') return <Clock size={16} />;
    if (mode === 'black') return <Circle size={14} fill="currentColor" />;
    return <Sparkles size={15} />;
};

// Miniature visual thumbnail illustrating each car player theme layout and palette.
const CarPresetPreview = ({ preset }: { preset: CarPlayerPreset }) => {
    if (preset === 'vinyl') {
        return (
            <svg className="car-preset-svg" viewBox="0 0 160 96" fill="none" aria-hidden="true">
                <defs>
                    <linearGradient id="car-prev-vinyl-bg" x1="0" y1="0" x2="160" y2="96" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#1b2638" />
                        <stop offset="100%" stopColor="#0f1522" />
                    </linearGradient>
                    <radialGradient id="car-prev-vinyl-glow" cx="74%" cy="46%" r="44%">
                        <stop offset="0%" stopColor="#e8b88a" stopOpacity="0.32" />
                        <stop offset="100%" stopColor="#e8b88a" stopOpacity="0" />
                    </radialGradient>
                    <linearGradient id="car-prev-vinyl-label" x1="94" y1="24" x2="130" y2="60" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#f0b682" />
                        <stop offset="100%" stopColor="#9c5a44" />
                    </linearGradient>
                </defs>
                <rect width="160" height="96" rx="10" fill="url(#car-prev-vinyl-bg)" />
                <rect width="160" height="96" rx="10" fill="url(#car-prev-vinyl-glow)" />
                <rect x="14" y="24" width="44" height="5" rx="2.5" fill="#ffffff" fillOpacity="0.3" />
                <rect x="14" y="36" width="60" height="8" rx="4" fill="#f7dec2" />
                <rect x="14" y="50" width="50" height="5" rx="2.5" fill="#ffffff" fillOpacity="0.32" />
                <circle cx="114" cy="43" r="27" fill="#12141b" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="1.2" />
                <circle cx="114" cy="43" r="21" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="1" />
                <circle cx="114" cy="43" r="15" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="1" />
                <circle cx="114" cy="43" r="11" fill="url(#car-prev-vinyl-label)" />
                <circle cx="114" cy="43" r="2.5" fill="#10131a" />
                <path d="M138 18 L131 40 L124 49" stroke="#e9edf5" strokeWidth="2.2" strokeLinecap="round" />
                <circle cx="138" cy="18" r="3.5" fill="#d5dce8" />
                <rect x="14" y="75" width="132" height="2.4" rx="1.2" fill="#ffffff" fillOpacity="0.18" />
                <rect x="14" y="75" width="56" height="2.4" rx="1.2" fill="#e8b88a" />
                <rect x="14" y="83" width="22" height="4" rx="2" fill="#ffffff" fillOpacity="0.55" />
                <circle cx="80" cy="85" r="4.8" fill="#e8b88a" />
                <circle cx="67" cy="85" r="2.4" fill="#ffffff" fillOpacity="0.55" />
                <circle cx="93" cy="85" r="2.4" fill="#ffffff" fillOpacity="0.55" />
            </svg>
        );
    }
    if (preset === 'violetLyrics') {
        return (
            <svg className="car-preset-svg" viewBox="0 0 160 96" fill="none" aria-hidden="true">
                <defs>
                    <linearGradient id="car-prev-violet-bg" x1="0" y1="0" x2="160" y2="96" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#312054" />
                        <stop offset="55%" stopColor="#1e1538" />
                        <stop offset="100%" stopColor="#110c21" />
                    </linearGradient>
                    <radialGradient id="car-prev-violet-glow" cx="50%" cy="40%" r="55%">
                        <stop offset="0%" stopColor="#c084fc" stopOpacity="0.34" />
                        <stop offset="100%" stopColor="#c084fc" stopOpacity="0" />
                    </radialGradient>
                </defs>
                <rect width="160" height="96" rx="10" fill="url(#car-prev-violet-bg)" />
                <rect width="160" height="96" rx="10" fill="url(#car-prev-violet-glow)" />
                <rect x="34" y="18" width="92" height="5" rx="2.5" fill="#e9d5ff" fillOpacity="0.28" />
                <rect x="20" y="31" width="120" height="12" rx="6" fill="#f3e8ff" />
                <rect x="38" y="49" width="84" height="6" rx="3" fill="#d8b4fe" fillOpacity="0.48" />
                <path d="M12 71 Q34 64 56 71 T100 71 T148 71" stroke="#c084fc" strokeWidth="2.4" strokeLinecap="round" fill="none" />
                <path d="M12 73 Q34 79 56 73 T100 73 T148 73" stroke="#e9d5ff" strokeOpacity="0.35" strokeWidth="1.4" fill="none" />
                <rect x="14" y="83" width="24" height="4" rx="2" fill="#e9d5ff" fillOpacity="0.55" />
                <circle cx="80" cy="85" r="4.8" fill="#ead5ff" />
                <circle cx="67" cy="85" r="2.4" fill="#ffffff" fillOpacity="0.55" />
                <circle cx="93" cy="85" r="2.4" fill="#ffffff" fillOpacity="0.55" />
            </svg>
        );
    }
    if (preset === 'liquidMesh') {
        return (
            <svg className="car-preset-svg" viewBox="0 0 160 96" fill="none" aria-hidden="true">
                <defs>
                    <linearGradient id="car-prev-liquid-bg" x1="0" y1="0" x2="160" y2="96" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#14234a" />
                        <stop offset="52%" stopColor="#1f2752" />
                        <stop offset="100%" stopColor="#2d1c36" />
                    </linearGradient>
                    <radialGradient id="car-prev-liquid-orb1" cx="24%" cy="34%" r="44%">
                        <stop offset="0%" stopColor="#5686e8" stopOpacity="0.7" />
                        <stop offset="100%" stopColor="#5686e8" stopOpacity="0" />
                    </radialGradient>
                    <radialGradient id="car-prev-liquid-orb2" cx="82%" cy="74%" r="46%">
                        <stop offset="0%" stopColor="#ff8f6b" stopOpacity="0.62" />
                        <stop offset="100%" stopColor="#ff8f6b" stopOpacity="0" />
                    </radialGradient>
                    <linearGradient id="car-prev-liquid-art" x1="16" y1="18" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#6ea8ff" />
                        <stop offset="100%" stopColor="#ff8f6b" />
                    </linearGradient>
                </defs>
                <rect width="160" height="96" rx="10" fill="url(#car-prev-liquid-bg)" />
                <rect width="160" height="96" rx="10" fill="url(#car-prev-liquid-orb1)" />
                <rect width="160" height="96" rx="10" fill="url(#car-prev-liquid-orb2)" />
                <rect x="17" y="18" width="40" height="40" rx="8" fill="url(#car-prev-liquid-art)" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="1" />
                <rect x="17" y="63" width="32" height="4.5" rx="2.2" fill="#ffffff" fillOpacity="0.92" />
                <rect x="17" y="70" width="22" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.48" />
                <rect x="17" y="78" width="40" height="2" rx="1" fill="#ffffff" fillOpacity="0.25" />
                <rect x="17" y="78" width="20" height="2" rx="1" fill="#ffffff" />
                <circle cx="20" cy="86" r="1.8" fill="#ffffff" fillOpacity="0.55" />
                <circle cx="28" cy="86" r="2.1" fill="#ffffff" fillOpacity="0.72" />
                <circle cx="37" cy="86" r="4" fill="#ffffff" />
                <circle cx="46" cy="86" r="2.1" fill="#ffffff" fillOpacity="0.72" />
                <circle cx="54" cy="86" r="1.8" fill="#ff8f6b" />
                <rect x="74" y="21" width="54" height="5" rx="2.5" fill="#ffffff" fillOpacity="0.26" />
                <rect x="74" y="33" width="70" height="9" rx="4.5" fill="#ffffff" />
                <rect x="74" y="48" width="60" height="6" rx="3" fill="#ffffff" fillOpacity="0.55" />
                <rect x="74" y="60" width="48" height="4.5" rx="2.2" fill="#ffffff" fillOpacity="0.28" />
            </svg>
        );
    }
    return (
        <svg className="car-preset-svg" viewBox="0 0 160 96" fill="none" aria-hidden="true">
            <defs>
                <linearGradient id="car-prev-film-bg" x1="0" y1="12" x2="160" y2="74" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#3a2b1f" />
                    <stop offset="50%" stopColor="#261c15" />
                    <stop offset="100%" stopColor="#17120e" />
                </linearGradient>
                <radialGradient id="car-prev-film-spot" cx="50%" cy="44%" r="54%">
                    <stop offset="0%" stopColor="#f5c678" stopOpacity="0.34" />
                    <stop offset="100%" stopColor="#f5c678" stopOpacity="0" />
                </radialGradient>
            </defs>
            <rect width="160" height="96" rx="10" fill="#0b0907" />
            <rect x="0" y="13" width="160" height="56" fill="url(#car-prev-film-bg)" />
            <rect x="0" y="13" width="160" height="56" fill="url(#car-prev-film-spot)" />
            <rect x="10" y="4.5" width="7" height="4" rx="1" fill="#f5deb3" fillOpacity="0.22" />
            <rect x="26" y="4.5" width="7" height="4" rx="1" fill="#f5deb3" fillOpacity="0.22" />
            <rect x="42" y="4.5" width="7" height="4" rx="1" fill="#f5deb3" fillOpacity="0.22" />
            <rect x="111" y="4.5" width="7" height="4" rx="1" fill="#f5deb3" fillOpacity="0.22" />
            <rect x="127" y="4.5" width="7" height="4" rx="1" fill="#f5deb3" fillOpacity="0.22" />
            <rect x="143" y="4.5" width="7" height="4" rx="1" fill="#f5deb3" fillOpacity="0.22" />
            <rect x="38" y="31" width="84" height="5" rx="2.5" fill="#f5deb3" fillOpacity="0.32" />
            <rect x="22" y="42" width="116" height="8" rx="4" fill="#fff2d6" />
            <rect x="48" y="55" width="64" height="4.5" rx="2.2" fill="#f5deb3" fillOpacity="0.38" />
            <rect x="14" y="74" width="132" height="2" rx="1" fill="#f5deb3" fillOpacity="0.2" />
            <rect x="14" y="74" width="64" height="2" rx="1" fill="#f5c678" />
            <rect x="14" y="83" width="22" height="4" rx="2" fill="#f5deb3" fillOpacity="0.52" />
            <circle cx="80" cy="85" r="4.6" fill="#f5c678" />
            <circle cx="67" cy="85" r="2.2" fill="#f5deb3" fillOpacity="0.6" />
            <circle cx="93" cy="85" r="2.2" fill="#f5deb3" fillOpacity="0.6" />
        </svg>
    );
};

// One choice switches the entire player preset.
export const CarPlayerThemeOverlay = ({ onClose, abovePlayer }: { onClose: () => void; abovePlayer: boolean }) => {
    const { t } = useTranslation();
    const panelRef = useRef<HTMLDivElement>(null);
    useCarModalPresentation(true, panelRef);
    const look = useCarPlayerSettingsStore(state => state.carPlayerLook);
    const selected = look.dock;
    const setLook = useCarPlayerSettingsStore(state => state.setCarPlayerLook);

    return (
        <section id="tv-layer-effects" data-tv-layer="effects" className="tv-overlay tv-effects-overlay"
            data-above-car-player={abovePlayer || undefined}
            onClick={dismissTvOverlayOnBackdrop(onClose)}>
            <div ref={panelRef} className="tv-overlay-panel tv-effects-panel is-car-sheet"
                role="dialog" aria-modal="true" aria-labelledby="tv-effects-title"
                onClick={event => event.stopPropagation()}>
                <header className="tv-overlay-header">
                    <div>
                        <span className="tv-overlay-icon"><Palette size={22} /></span>
                        <span><h2 id="tv-effects-title">{t('tv.carThemes.presets')}</h2></span>
                    </div>
                    <TvOverlayCloseButton onClose={onClose} />
                </header>
                <div className="tv-effects-body">
                    <div className="tv-effects-grid car-preset-grid" data-tv-focus-group="car-presets">
                        {CAR_PLAYER_PRESETS.map(dock => {
                            const label = t(`tv.carThemes.${dock}`);
                            const active = dock === selected;
                            return (
                                <button key={dock} type="button"
                                    className={active ? 'tv-effects-option car-preset-card is-selected' : 'tv-effects-option car-preset-card'}
                                    data-tv-focusable="true" data-tv-focus-key={`car-dock-${dock}`}
                                    aria-label={label} title={label}
                                    aria-pressed={active} onClick={() => setLook({ ...look, dock })}>
                                    <span className="car-preset-thumb" data-preset={dock} aria-hidden="true">
                                        <CarPresetPreview preset={dock} />
                                    </span>
                                    {active && (
                                        <span className="car-preset-check" aria-hidden="true">
                                            <Check size={14} strokeWidth={3} />
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                    <div className="car-look-quick">
                        <section className="car-look-group" aria-labelledby="car-color-title">
                            <h3 id="car-color-title" className="car-color-heading">{t('tv.carThemes.color')}</h3>
                            <div className="tv-effects-grid car-color-grid" data-tv-focus-group="car-colors">
                                {CAR_PLAYER_COLORS.map(color => {
                                    const active = (look.color ?? 'preset') === color;
                                    const label = t(`tv.carThemes.${color}`);
                                    return (
                                        <button key={color} type="button" data-color={color}
                                            className={active ? 'tv-effects-option is-selected' : 'tv-effects-option'}
                                            data-tv-focusable="true" data-tv-focus-key={`car-color-${color}`}
                                            aria-label={label} title={label} aria-pressed={active}
                                            onClick={() => setLook({ ...look, color: color === 'preset' ? undefined : color })}>
                                            <span className="car-color-swatch" data-color={color} aria-hidden="true" />
                                            {active && <span className="car-quick-check" aria-hidden="true"><Check size={12} /></span>}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                        <section className="car-look-group" aria-labelledby="car-lighting-title">
                            <h3 id="car-lighting-title" className="car-color-heading">{t('tv.carThemes.lighting')}</h3>
                            <div className="tv-effects-grid car-color-grid" data-tv-focus-group="car-lighting">
                                {CAR_LIGHTING_MODES.map(mode => {
                                    const active = (look.lighting ?? 'preset') === mode;
                                    const label = t(`tv.carThemes.lightingMode.${mode}`);
                                    return (
                                        <button key={mode} type="button"
                                            className={active ? 'tv-effects-option is-selected' : 'tv-effects-option'}
                                            data-tv-focusable="true" data-tv-focus-key={`car-lighting-${mode}`}
                                            aria-label={label} title={label} aria-pressed={active}
                                            onClick={() => setLook({ ...look, lighting: mode === 'preset' ? undefined : mode })}>
                                            <span className="car-lighting-glyph" aria-hidden="true">{renderLightingGlyph(mode)}</span>
                                            {active && <span className="car-quick-check" aria-hidden="true"><Check size={12} /></span>}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    </div>
                    {look.lighting === 'schedule' && (
                        <div className="car-lighting-times">
                            {(['dayStart', 'nightStart'] as const).map(field => {
                                const label = t(`tv.carThemes.${field}`);
                                const time = look[field] ?? (field === 'dayStart' ? CAR_DAY_START : CAR_NIGHT_START);
                                return (
                                    <div key={field} className="car-lighting-time">
                                        <label htmlFor={`car-lighting-${field}`}>{label}</label>
                                        <button type="button" data-tv-focusable="true"
                                            data-tv-focus-key={`car-lighting-${field}-earlier`}
                                            aria-label={t('tv.carThemes.lightingEarlier', { label })}
                                            onClick={() => setLook({ ...look, [field]: adjustCarLightingTime(time, -15) })}>
                                            <ChevronLeft size={20} />
                                        </button>
                                        <input type="time" id={`car-lighting-${field}`} value={time}
                                            onChange={event => {
                                                const value = parseCarLightingTime(event.target.value);
                                                if (value) setLook({ ...look, [field]: value });
                                            }} />
                                        <button type="button" data-tv-focusable="true"
                                            data-tv-focus-key={`car-lighting-${field}-later`}
                                            aria-label={t('tv.carThemes.lightingLater', { label })}
                                            onClick={() => setLook({ ...look, [field]: adjustCarLightingTime(time, 15) })}>
                                            <ChevronRight size={20} />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    <div className="tv-effects-grid car-spectrum-grid" data-tv-focus-group="car-spectrum"
                        role="group" aria-label={t('tv.carThemes.spectrum')}>
                        {(['preset', ...CAR_SPECTRUM_STYLES] as const).map(style => {
                            const active = (look.spectrum ?? 'preset') === style;
                            const label = style === 'preset'
                                ? t('tv.carThemes.preset')
                                : t(`tv.carThemes.spectrumStyle.${style}`);
                            return (
                                <button key={style} type="button"
                                    className={active ? 'tv-effects-option car-spectrum-card is-selected' : 'tv-effects-option car-spectrum-card'}
                                    data-tv-focusable="true" data-tv-focus-key={`car-spectrum-${style}`}
                                    aria-label={label} title={label} aria-pressed={active}
                                    onClick={() => setLook({ ...look, spectrum: style === 'preset' ? undefined : style })}>
                                    <CarSpectrumPreview spectrumStyle={style} />
                                    {active && <span className="car-preset-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>}
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        </section>
    );
};
