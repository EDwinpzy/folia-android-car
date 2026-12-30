import { Check, ChevronLeft, ChevronRight, Circle, Clock, Monitor, Moon, Sparkles, Sun } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import {
    CAR_DAY_START, CAR_LIGHTING_MODES, CAR_NIGHT_START, CAR_PLAYER_COLORS, CAR_PLAYER_PRESETS, parseCarLightingTime,
    type CarLightingMode,
} from '../types/carPlayerLook';
import { TvOverlayCloseButton } from '../tv/components/TvOverlayCloseButton';
import { useCarModalPresentation } from './carMotion';
import { adjustCarLightingTime } from './carLighting';

const renderLightingGlyph = (mode: CarLightingMode) => {
    if (mode === 'day') return <Sun size={16} />;
    if (mode === 'night') return <Moon size={16} />;
    if (mode === 'system') return <Monitor size={16} />;
    if (mode === 'schedule') return <Clock size={16} />;
    if (mode === 'black') return <Circle size={14} fill="currentColor" />;
    return <Sparkles size={15} />;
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
            data-above-car-player={abovePlayer || undefined}>
            <div ref={panelRef} className="tv-overlay-panel tv-effects-panel is-car-sheet"
                role="dialog" aria-modal="true" aria-labelledby="tv-effects-title"
                onClick={event => event.stopPropagation()}>
                <header className="tv-overlay-header">
                    <div>
                        <span className="tv-overlay-icon"><Sparkles size={22} /></span>
                        <span><h2 id="tv-effects-title">{t('tv.carThemes.presets')}</h2></span>
                    </div>
                    <TvOverlayCloseButton onClose={onClose} />
                </header>
                <div className="tv-effects-body">
                    <div className="tv-effects-grid car-preset-grid" data-tv-focus-group="car-presets">
                        {CAR_PLAYER_PRESETS.map(dock => (
                            <button key={dock} type="button"
                                className={dock === selected ? 'tv-effects-option is-selected' : 'tv-effects-option'}
                                data-tv-focusable="true" data-tv-focus-key={`car-dock-${dock}`}
                                aria-pressed={dock === selected} onClick={() => setLook({ ...look, dock })}>
                                <span className="car-preset-thumb" data-preset={dock} aria-hidden="true" />
                                <strong>{t(`tv.carThemes.${dock}`)}</strong>
                                {dock === selected && <Check size={18} />}
                            </button>
                        ))}
                    </div>
                    <h3 className="car-color-heading">{t('tv.carThemes.color')}</h3>
                    <div className="tv-effects-grid car-color-grid" data-tv-focus-group="car-colors">
                        {CAR_PLAYER_COLORS.map(color => (
                            <button key={color} type="button" data-color={color}
                                className={(look.color ?? 'preset') === color ? 'tv-effects-option is-selected' : 'tv-effects-option'}
                                data-tv-focusable="true" data-tv-focus-key={`car-color-${color}`}
                                aria-pressed={(look.color ?? 'preset') === color}
                                onClick={() => setLook({ ...look, color: color === 'preset' ? undefined : color })}>
                                <span className="car-color-swatch" data-color={color} aria-hidden="true" />
                                <strong>{t(`tv.carThemes.${color}`)}</strong>
                                {(look.color ?? 'preset') === color && <Check size={18} />}
                            </button>
                        ))}
                    </div>
                    <h3 className="car-color-heading">{t('tv.carThemes.lighting')}</h3>
                    <div className="tv-effects-grid car-color-grid" data-tv-focus-group="car-lighting">
                        {CAR_LIGHTING_MODES.map(mode => {
                            const active = (look.lighting ?? 'preset') === mode;
                            return (
                                <button key={mode} type="button"
                                    className={active ? 'tv-effects-option is-selected' : 'tv-effects-option'}
                                    data-tv-focusable="true" data-tv-focus-key={`car-lighting-${mode}`}
                                    aria-pressed={active}
                                    onClick={() => setLook({ ...look, lighting: mode === 'preset' ? undefined : mode })}>
                                    <span className="car-lighting-glyph" aria-hidden="true">{renderLightingGlyph(mode)}</span>
                                    <strong>{t(`tv.carThemes.lightingMode.${mode}`)}</strong>
                                    {active && <Check size={18} />}
                                </button>
                            );
                        })}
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
                </div>
            </div>
        </section>
    );
};
