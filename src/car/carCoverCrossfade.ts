export type CarCoverLayer = {
    key: string;
    src: string;
    initialOpacity: number;
};

// Pure layer bookkeeping for car cover crossfades: keep outgoing covers underneath until the top cover is opaque.

export const MAX_CAR_COVER_LAYERS = 4;

export const pushCarCoverLayer = (
    layers: CarCoverLayer[],
    src: string,
    key: string,
    instant = false,
): CarCoverLayer[] => {
    const top = layers[layers.length - 1];
    if (top?.src === src) return layers;
    if (instant || layers.length === 0) return [{ key, src, initialOpacity: 1 }];
    return [...layers.slice(-(MAX_CAR_COVER_LAYERS - 1)), { key, src, initialOpacity: 0 }];
};

export const settleCarCoverLayers = (
    layers: CarCoverLayer[],
    settledKey: string,
): CarCoverLayer[] => {
    const top = layers[layers.length - 1];
    if (!top || top.key !== settledKey || layers.length === 1) return layers;
    return [{ ...top, initialOpacity: 1 }];
};
