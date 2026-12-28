import { Check, Sparkles } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import { CAR_PLAYER_THEMES } from '../types/carPlayerTheme';
import { TvOverlayCloseButton } from '../tv/components/TvOverlayCloseButton';
import { useCarSheetPresentation } from './carMotion';

// The car theme sheet replaces the separate lyric and background pickers.
export const CarPlayerThemeOverlay = ({ onClose, abovePlayer }: { onClose: () => void; abovePlayer: boolean }) => {
    const { t } = useTranslation();
    const panelRef = useRef<HTMLDivElement>(null);
    const sheetHandlers = useCarSheetPresentation(true, panelRef, onClose);
    const theme = useCarPlayerSettingsStore(state => state.carPlayerTheme);
    const setTheme = useCarPlayerSettingsStore(state => state.setCarPlayerTheme);

    return (
        <section id="tv-layer-effects" data-tv-layer="effects" className="tv-overlay tv-effects-overlay"
            data-above-car-player={abovePlayer || undefined}>
            <div ref={panelRef} className="tv-overlay-panel tv-effects-panel is-car-sheet"
                role="dialog" aria-modal="true" aria-labelledby="tv-effects-title" {...sheetHandlers}>
                <div className="car-sheet-grabber" aria-hidden="true"><span /></div>
                <header className="tv-overlay-header" style={{ touchAction: 'none' }}>
                    <div>
                        <span className="tv-overlay-icon"><Sparkles size={22} /></span>
                        <span><h2 id="tv-effects-title">{t('tv.carThemes.title')}</h2></span>
                    </div>
                    <TvOverlayCloseButton onClose={onClose} />
                </header>
                <div className="tv-effects-body">
                    <div className="tv-effects-grid car-theme-grid" data-tv-focus-group="car-themes">
                        {CAR_PLAYER_THEMES.map(id => (
                            <button key={id} type="button"
                                className={id === theme ? 'tv-effects-option is-selected' : 'tv-effects-option'}
                                data-tv-focusable="true" data-tv-focus-key={`car-theme-${id}`}
                                aria-pressed={id === theme} onClick={() => setTheme(id)}>
                                <span className="car-theme-swatch" data-car-theme={id} aria-hidden="true" />
                                <strong>{t(`tv.carThemes.${id}`)}</strong>
                                {id === theme && <Check size={18} />}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </section>
    );
};
