// @vitest-environment jsdom
// Verifies that TvLoginOverlay exposes logout for signed-in providers and hides it when signed out.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TvLoginOverlay } from '../../../src/tv/components/TvLoginOverlay';
import type { TvAccountModel } from '../../../src/tv/hooks/useTvAccount';
import type { ProviderAccountSummary } from '../../../src/types/onlineMusic';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../src/hooks/useMediaQuery', () => ({
    useMediaQuery: () => false,
}));

vi.mock('../../../src/car/carMotion', () => ({
    useCarModalPresentation: () => undefined,
}));

const makeProvider = (overrides: Partial<ProviderAccountSummary> = {}): ProviderAccountSummary => ({
    providerId: 'netease',
    displayName: '网易云音乐',
    shortName: '网易云',
    status: 'authenticated',
    requiresAccount: true,
    availability: { configured: true, reachable: true },
    user: { id: 'u1', nickname: '测试车主' },
    ...overrides,
} as ProviderAccountSummary);

const makeAccount = (provider: ProviderAccountSummary, logout: TvAccountModel['logout']): TvAccountModel => ({
    providers: [provider],
    activeProviderId: provider.providerId,
    activeProvider: provider,
    activeAccount: { user: provider.user ?? null },
    login: null,
    pendingSwitch: null,
    lastLoginCompletion: null,
    logoutPending: false,
    isAuthenticated: Boolean(provider.user),
    providerLabel: provider.shortName || provider.displayName,
    startLogin: vi.fn(),
    startLoginFor: vi.fn(),
    retryLogin: vi.fn(),
    selectProvider: vi.fn(),
    confirmSwitch: vi.fn(),
    cancelSwitch: vi.fn(),
    selectLoginMethod: vi.fn(),
    closeLogin: vi.fn(),
    restartLoginService: vi.fn(),
    logout,
} as unknown as TvAccountModel);

describe('TvLoginOverlay logout', () => {
    let host: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
    });

    afterEach(() => {
        act(() => root.unmount());
        host.remove();
    });

    it('shows the signed-in user and calls logout for an authenticated provider', async () => {
        const logout = vi.fn().mockResolvedValue({ status: 'logged-out', providerId: 'netease' });
        const account = makeAccount(makeProvider(), logout);

        await act(async () => {
            root.render(React.createElement(TvLoginOverlay, {
                account,
                startError: null,
                onSwitchConfirmed: () => undefined,
                car: true,
            }));
        });

        expect(host.querySelector('.tv-account-user')?.textContent).toBe('测试车主');
        const logoutButton = host.querySelector<HTMLButtonElement>('[data-tv-focus-key="login-logout"]');
        expect(logoutButton).not.toBeNull();
        expect(host.querySelector('[data-tv-focus-key="login-start-current"]')).toBeNull();

        await act(async () => {
            logoutButton?.click();
            await Promise.resolve();
        });

        expect(logout).toHaveBeenCalledWith('netease');
        expect(host.querySelector('.tv-account-status')?.textContent).toBe('status.loggedOut');
    });

    it('hides logout and shows login for a signed-out provider', async () => {
        const logout = vi.fn();
        const account = makeAccount(makeProvider({ status: 'anonymous', user: null }), logout);

        await act(async () => {
            root.render(React.createElement(TvLoginOverlay, {
                account,
                startError: null,
                onSwitchConfirmed: () => undefined,
                car: true,
            }));
        });

        expect(host.querySelector('[data-tv-focus-key="login-logout"]')).toBeNull();
        expect(host.querySelector('[data-tv-focus-key="login-start-current"]')).not.toBeNull();
    });
});
