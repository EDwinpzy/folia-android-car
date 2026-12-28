import { Check, ImagePlus, Sparkles } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CAR_BACKGROUND_IMAGE_ACCEPT } from '../services/carBackgroundImage';
import { CAR_BACKGROUNDS, CAR_DOCK_STYLES } from '../types/carPlayerLook';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import { CAR_PLAYER_THEMES } from '../types/carPlayerTheme';
import { TvOverlayCloseButton } from '../tv/components/TvOverlayCloseButton';
import { useCarSheetPresentation } from './carMotion';

// The car appearance sheet previews dock, background and lyric theme choices independently.
export const CarPlayerThemeOverlay = ({ onClose, abovePlayer }: { onClose: () => void; abovePlayer: boolean }) => {
    const { t } = useTranslation();
    const panelRef = useRef<HTMLDivElement>(null);
    const sheetHandlers = useCarSheetPresentation(true, panelRef, onClose);
    const theme = useCarPlayerSettingsStore(state => state.carPlayerTheme);
    const setTheme = useCarPlayerSettingsStore(state => state.setCarPlayerTheme);
    const look = useCarPlayerSettingsStore(state => state.carPlayerLook);
    const setLook = useCarPlayerSettingsStore(state => state.setCarPlayerLook);
    const uploadBackground = useCarPlayerSettingsStore(state => state.uploadBackground);
    const saving = useCarPlayerSettingsStore(state => state.savingBackground);
    const fileInput = useRef<HTMLInputElement>(null);
    const [notice, setNotice] = useState('');
    const selectPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setNotice('');
        try {
            const saved = await uploadBackground(file);
            setNotice(saved ? '' : 'tv.carThemes.invalidImage');
        } catch (error) {
            console.warn('[Car Player] Could not save background image', error);
            setNotice('tv.carThemes.imageSaveFailed');
        }
    };

    return (
        <section id="tv-layer-effects" data-tv-layer="effects" className="tv-overlay tv-effects-overlay"
            data-above-car-player={abovePlayer || undefined}>
            <div ref={panelRef} className="tv-overlay-panel tv-effects-panel is-car-sheet"
                role="dialog" aria-modal="true" aria-labelledby="tv-effects-title" {...sheetHandlers}>
                <div className="car-sheet-grabber" aria-hidden="true"><span /></div>
                <header className="tv-overlay-header" style={{ touchAction: 'none' }}>
                    <div>
                        <span className="tv-overlay-icon"><Sparkles size={22} /></span>
                        <span><h2 id="tv-effects-title">{t('tv.carThemes.appearance')}</h2></span>
                    </div>
                    <TvOverlayCloseButton onClose={onClose} />
                </header>
                <div className="tv-effects-body">
                    <section className="tv-effects-section" aria-labelledby="car-dock-title">
                        <h3 id="car-dock-title">{t('tv.carThemes.dockTitle')}</h3>
                        <div className="tv-effects-grid car-appearance-grid" data-tv-focus-group="car-docks">
                            {CAR_DOCK_STYLES.map(dock => (
                                <button key={dock} type="button" className={`tv-effects-option${dock === look.dock ? ' is-selected' : ''}`}
                                    data-tv-focusable="true" data-tv-focus-key={`car-dock-${dock}`}
                                    aria-pressed={dock === look.dock} onClick={() => setLook({ ...look, dock })}>
                                    <strong>{t(`tv.carThemes.${dock}`)}</strong>
                                    {dock === look.dock && <Check size={18} />}
                                </button>
                            ))}
                        </div>
                    </section>
                    <section className="tv-effects-section" aria-labelledby="car-background-title">
                        <h3 id="car-background-title">{t('tv.carThemes.backgroundTitle')}</h3>
                        <div className="tv-effects-grid car-appearance-grid" data-tv-focus-group="car-backgrounds">
                            {CAR_BACKGROUNDS.map(background => (
                                <button key={background} type="button"
                                    className={`tv-effects-option${background === look.background ? ' is-selected' : ''}`}
                                    data-tv-focusable="true" data-tv-focus-key={`car-background-${background}`}
                                    aria-pressed={background === look.background} disabled={saving}
                                    onClick={() => setLook({ ...look, background })}>
                                    <span className="car-theme-swatch" data-car-background={background} aria-hidden="true" />
                                    <strong>{t(`tv.carThemes.backgrounds.${background}`)}</strong>
                                    {background === look.background && <Check size={18} />}
                                </button>
                            ))}
                            <button type="button" className="tv-effects-option" disabled={saving}
                                data-tv-focusable="true" data-tv-focus-key="car-background-upload"
                                onClick={() => fileInput.current?.click()}>
                                <ImagePlus size={20} />
                                <strong>{t('tv.carThemes.chooseImage')}</strong>
                            </button>
                            <input ref={fileInput} hidden type="file" tabIndex={-1}
                                accept={CAR_BACKGROUND_IMAGE_ACCEPT} onChange={event => void selectPhoto(event)} />
                        </div>
                        <small role="status">{t(saving ? 'tv.carThemes.savingImage' : notice || 'tv.carThemes.imageHint')}</small>
                    </section>
                    <h3 className="car-lyric-theme-title">{t('tv.effects.lyrics')}</h3>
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
