import { useEffect, useRef } from 'react';
import {
    registerNativeMediaActionReady,
    registerNativeOpenPlayerHandler,
} from '../services/nativePlaybackBridge';

type NativeMediaActions = {
    play: () => void | Promise<void>;
    pause: () => void | Promise<void>;
    toggle: () => void | Promise<void>;
    next: () => void | Promise<void>;
    previous: () => void | Promise<void>;
    openPlayer?: () => void | Promise<void>;
};

export const useNativeMediaActions = (actions: NativeMediaActions) => {
    const actionsRef = useRef(actions);
    actionsRef.current = actions;

    useEffect(() => {
        const listener = (event: Event) => {
            const action = (event as CustomEvent<{ action?: string }>).detail?.action;
            const current = actionsRef.current;
            if (action === 'play') void current.play();
            else if (action === 'pause') void current.pause();
            else if (action === 'toggle') void current.toggle();
            else if (action === 'next') void current.next();
            else if (action === 'previous') void current.previous();
        };
        const openPlayer = () => { void actionsRef.current.openPlayer?.(); };
        window.addEventListener('folia-native-media-action', listener);
        registerNativeMediaActionReady(true);
        registerNativeOpenPlayerHandler(openPlayer);
        return () => {
            window.removeEventListener('folia-native-media-action', listener);
            registerNativeMediaActionReady(false);
            registerNativeOpenPlayerHandler(null);
        };
    }, []);
};
