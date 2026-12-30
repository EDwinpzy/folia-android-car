// src/car/main.tsx

import { Buffer } from 'buffer';
import React from 'react';
import ReactDOM from 'react-dom/client';
import i18n, { detectSystemLanguage } from '../i18n/config';
import { installNativeAndroidBridge } from '../services/nativeAndroidBridge';
import { useOnlineProviderAccountStore } from '../stores/useOnlineProviderAccountStore';
import { TvApp } from '../tv/TvApp';
import { hydrateTvProviderAccount } from '../tv/services/tvProviderData';
import '../tv/tv.css';
import './car.css';
import './carApple.css';
import './cockpit.css';
import './carQueue.css';
import './carPlayer.css';
import './carDriving.css';
import './carLighting.css';
import './carModal.css';

// @ts-ignore The online provider adapters expect Node's Buffer during request signing.
globalThis.Buffer = Buffer;

const isAndroidCapacitor = typeof window !== 'undefined'
    && (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === 'android';

if (isAndroidCapacitor) {
    if ('serviceWorker' in navigator) {
        void navigator.serviceWorker.getRegistrations()
            .then(registrations => Promise.all(registrations.map(registration => registration.unregister())))
            .catch(() => undefined);
    }
    if ('caches' in window) {
        void window.caches.keys()
            .then(keys => Promise.all(
                keys.filter(key => key.startsWith('workbox-precache')).map(key => window.caches.delete(key)),
            ))
            .catch(() => undefined);
    }
}

const syncSystemLanguage = () => void i18n.changeLanguage(detectSystemLanguage());
syncSystemLanguage();
window.addEventListener('languagechange', syncSystemLanguage);

void installNativeAndroidBridge({ installPlaybackBridge: false });
void hydrateTvProviderAccount(useOnlineProviderAccountStore.getState().activeProviderId)
    .catch(() => undefined);

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Could not find car root element');

ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
        <TvApp variant="car" />
    </React.StrictMode>,
);
