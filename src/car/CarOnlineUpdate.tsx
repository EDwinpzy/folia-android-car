import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCarUpdateSettingsStore } from '../stores/useCarUpdateSettingsStore';

// Car automatic-update switch row in the settings list.
export const CarOnlineUpdate = () => {
    const { t } = useTranslation();
    const autoUpdate = useCarUpdateSettingsStore(state => state.autoUpdate);
    const setAutoUpdate = useCarUpdateSettingsStore(state => state.setAutoUpdate);

    return (
        <button
            type="button"
            data-testid="car-online-update"
            data-tv-focusable="true"
            data-tv-focus-key="settings-auto-update"
            role="switch"
            aria-checked={autoUpdate}
            onClick={() => setAutoUpdate(!autoUpdate)}
        >
            <span className="car-settings-icon is-purple"><RefreshCw size={17} /></span>
            <span className="car-settings-label">{t('tv.car.autoUpdateShort')}</span>
            <span className={`car-update-switch${autoUpdate ? ' is-on' : ''}`} aria-hidden="true">
                <span />
            </span>
        </button>
    );
};
