import { Check, Sparkles } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import { CAR_PLAYER_COLORS, CAR_PLAYER_PRESETS } from '../types/carPlayerLook';
import { TvOverlayCloseButton } from '../tv/components/TvOverlayCloseButton';
import { useCarSheetPresentation } from './carMotion';

// One choice switches the entire player preset.
export const CarPlayerThemeOverlay = ({ onClose, abovePlayer }: { onClose: () => void; abovePlayer: boolean }) => {
    const { t } = useTranslation();
    const panelRef = useRef<HTMLDivElement>(null);
    const sheetHandlers = useCarSheetPresentation(true, panelRef, onClose);
    const look = useCarPlayerSettingsStore(state => state.carPlayerLook);
    const selected = look.dock;
    const setLook = useCarPlayerSettingsStore(state => state.setCarPlayerLook);

    return (
        <section id="tv-layer-effects" data-tv-layer="effects" className="tv-overlay tv-effects-overlay"
            data-above-car-player={abovePlayer || undefined}>
            <div ref={panelRef} className="tv-overlay-panel tv-effects-panel is-car-sheet"
                role="dialog" aria-modal="true" aria-labelledby="tv-effects-title" {...sheetHandlers}>
                <div className="car-sheet-grabber" aria-hidden="true"><span /></div>
                <header className="tv-overlay-header" style={{ touchAction: 'none' }}>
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
                                onClick={() => setLook({ dock: look.dock, color: color === 'preset' ? undefined : color })}>
                                <strong>{t(`tv.carThemes.${color}`)}</strong>
                                {(look.color ?? 'preset') === color && <Check size={18} />}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </section>
    );
};
