// src/tv/input/focusDom.ts
// DOM helpers for the TV focus layer. Focusable controls opt in explicitly; nothing here relies on
// sequential Tab order or browser default button focus.

export type TvLayerId =
    | 'home'
    | 'player'
    | 'controls'
    | 'effects'
    | 'queue'
    | 'car-player'
    | 'collection'
    | 'search'
    | 'login'
    | 'exit'
    | 'update'
    | 'failure';

const FOCUSABLE_SELECTOR = '[data-tv-focusable="true"]:not(:disabled):not([aria-disabled="true"])';

export const getActiveTvFocusElement = (): HTMLElement | null => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active.matches(FOCUSABLE_SELECTOR) && !active.closest('[inert]')
        ? active
        : null;
};

export const getTvFocusLayerRoot = (layer: TvLayerId): HTMLElement | null => {
    const root = document.getElementById(`tv-layer-${layer}`);
    return layer === 'controls' ? root?.closest<HTMLElement>('[data-tv-car-controls]') ?? root : root;
};

export const getTvFocusableElements = (layer: TvLayerId): HTMLElement[] => {
    const root = getTvFocusLayerRoot(layer);
    if (!root) return [];
    const owned = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    // 车机播放页的「去登录 / 重试」按钮画在舞台文案区（不属于底栏网格，不破坏 6 款主题布局），
    // 但它属于 controls 交互层，方向键/旋钮要能直接聚焦到它。
    const delegated = Array.from(document.querySelectorAll<HTMLElement>(
        `[data-tv-focus-layer="${layer}"] ${FOCUSABLE_SELECTOR}, ${FOCUSABLE_SELECTOR}[data-tv-focus-layer="${layer}"]`,
    ));
    return [...new Set([...owned, ...delegated])].filter(element => (
        !element.closest('[inert]') && element.getClientRects().length > 0
    ));
};

export const focusTvElement = (element: HTMLElement | null): boolean => {
    if (!element) return false;
    element.focus({ preventScroll: true });
    if (!element.closest('[data-tv-fixed-focus]')) {
        element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    }
    return document.activeElement === element;
};

export const focusTvElementByKey = (layer: TvLayerId, focusKey: string): boolean => {
    const element = getTvFocusableElements(layer).find(candidate => candidate.dataset.tvFocusKey === focusKey);
    return focusTvElement(element ?? null);
};

export const clickFocusedTvElement = (): boolean => {
    const element = getActiveTvFocusElement();
    if (!element) return false;
    element.click();
    return true;
};
