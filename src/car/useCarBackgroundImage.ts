import { useEffect, useState } from 'react';
import { readCarBackgroundImage } from '../services/carBackgroundImage';

// Read the device-local photo when selected and release its URL when leaving playback.
export const useCarBackgroundImage = (enabled: boolean, revision: number) => {
    const [image, setImage] = useState<{ revision: number; url: string } | null>(null);
    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        let url: string | undefined;
        void readCarBackgroundImage().then(blob => {
            if (cancelled || !blob) return;
            url = URL.createObjectURL(blob);
            setImage({ revision, url });
        });
        return () => {
            cancelled = true;
            if (url) URL.revokeObjectURL(url);
            setImage(null);
        };
    }, [enabled, revision]);
    return enabled && image?.revision === revision ? image.url : undefined;
};
