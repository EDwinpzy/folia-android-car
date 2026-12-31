import { useState } from 'react';
import { ChevronRight, Music2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { openDefaultMusicPlayerSettings } from './androidCarSettings';

// Car integration options are always on natively; only the default-player shortcut is shown.
export const CarIntegrationSettings = () => {
    const { t } = useTranslation();
    const [defaultsNotice, setDefaultsNotice] = useState('');

    const openDefaults = async () => {
        setDefaultsNotice('tv.car.openingSettings');
        const result = await openDefaultMusicPlayerSettings();
        setDefaultsNotice(result.opened ? 'tv.car.settingsOpened' : 'tv.car.unavailable');
    };

    return (
        <section className="car-integration" aria-labelledby="car-integration-title">
            <h2 id="car-integration-title" className="car-settings-section-title">{t('tv.car.integration.title')}</h2>
            <div className="car-settings-group">
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-default"
                    disabled={defaultsNotice === 'tv.car.openingSettings'} onClick={() => void openDefaults()}>
                    <span className="car-settings-icon is-green"><Music2 size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.defaultPlayer')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                {defaultsNotice && <p className="car-settings-footnote" role="status">{t(defaultsNotice)}</p>}
            </div>
        </section>
    );
};
