import { getFromCache, saveToCacheOrThrow } from './db';

// One user-selected raster image stored in the app's local database.
const CAR_BACKGROUND_IMAGE_KEY = 'folia_car_background_image';
export const CAR_BACKGROUND_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

export const readCarBackgroundImage = async (): Promise<Blob | null> => {
    const image = await getFromCache<Blob>(CAR_BACKGROUND_IMAGE_KEY);
    return image instanceof Blob ? image : null;
};

export const saveCarBackgroundImage = async (file: File): Promise<boolean> => {
    const supported = /^(image\/(jpeg|png|webp))$/i.test(file.type)
        || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name));
    if (!supported || !file.size || file.size > 16 * 1024 * 1024) return false;

    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        try {
            await image.decode();
        } catch {
            return false;
        }
        if (!image.naturalWidth || image.naturalWidth * image.naturalHeight > 24_000_000) return false;
        await saveToCacheOrThrow(CAR_BACKGROUND_IMAGE_KEY, file);
        return true;
    } finally {
        URL.revokeObjectURL(url);
    }
};
