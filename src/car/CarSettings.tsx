import { useState } from 'react';
import { ChevronRight, Music2, Sparkles, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TvAccountModel } from '../tv/hooks/useTvAccount';
import { openDefaultMusicPlayerSettings } from './androidCarSettings';

// Only expose preferences and system actions available on the head unit.
export const CarSettings = ({ account, onOpenAccount, onOpenEffects }: {
    account: TvAccountModel;
    onOpenAccount: () => void;
    onOpenEffects: () => void;
}) => {
    const { t } = useTranslation();
    const [notice, setNotice] = useState('');
    const openDefaults = async () => {
        setNotice('tv.car.openingSettings');
        const result = await openDefaultMusicPlayerSettings();
        setNotice(result.opened ? 'tv.car.settingsOpened' : 'tv.car.unavailable');
    };

    return (
        <section className="car-settings">
            <div className="car-settings-group">
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-account" onClick={onOpenAccount}>
                    <span className="car-settings-icon is-blue"><UserRound size={17} /></span>
                    <span className="car-settings-label">{t('tv.home.loginTitle')}</span>
                    <small>{account.providerLabel} · {account.activeAccount?.user?.nickname || t('tv.home.login')}</small>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-effects" onClick={onOpenEffects}>
                    <span className="car-settings-icon is-pink"><Sparkles size={17} /></span>
                    <span className="car-settings-label">{t('tv.carThemes.appearance')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-default"
                    disabled={notice === 'tv.car.openingSettings'} onClick={() => void openDefaults()}>
                    <span className="car-settings-icon is-green"><Music2 size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.defaultPlayer')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
            </div>
            <p className="car-settings-footnote" role="status">{t(notice || 'tv.car.defaultHint')}</p>
        </section>
    );
};
