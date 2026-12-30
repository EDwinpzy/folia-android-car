// Unit tests for the Android car release APK signature and badging verification gate.
import { expect, it } from 'vitest';
import {
    EXPECTED_RELEASE_CERT_SHA256,
    verifyApksignerOutput,
    verifyBadgingOutput,
} from '../../../dev/verify-android-release-apk.mjs';

it('accepts the official Folia Android release signing certificate', () => {
    const output = [
        'Signer #1 certificate DN: CN=Folia Android, OU=Release, O=EDwinpzy, L=Shanghai, ST=Shanghai, C=CN',
        `Signer #1 certificate SHA-256 digest: ${EXPECTED_RELEASE_CERT_SHA256}`,
    ].join('\n');
    expect(verifyApksignerOutput(output)).toEqual({
        ok: true,
        digest: EXPECTED_RELEASE_CERT_SHA256,
    });
});

it('rejects Android Debug certificates and unknown certificates', () => {
    const debugOut = [
        'Signer #1 certificate DN: C=US, O=Android, CN=Android Debug',
        'Signer #1 certificate SHA-256 digest: fc7b5f34840d92b2c5ed5a037166636a3138d299b1a4b2a186de399eaac93e11',
    ].join('\n');
    expect(verifyApksignerOutput(debugOut).ok).toBe(false);

    const wrongOut = [
        'Signer #1 certificate DN: CN=Other App',
        'Signer #1 certificate SHA-256 digest: 0000000000000000000000000000000000000000000000000000000000000000',
    ].join('\n');
    expect(verifyApksignerOutput(wrongOut).ok).toBe(false);
});

it('verifies package name, versionName, and rejects debuggable APKs', () => {
    const good = "package: name='top.izuna.foliamajor' versionCode='514' versionName='0.7.27-android.476'\n";
    expect(verifyBadgingOutput(good, '0.7.27-android.476')).toEqual({
        ok: true,
        packageName: 'top.izuna.foliamajor',
        versionCode: 514,
        versionName: '0.7.27-android.476',
    });

    const debuggable = `${good}application-debuggable\n`;
    expect(verifyBadgingOutput(debuggable, '0.7.27-android.476').ok).toBe(false);
    expect(verifyBadgingOutput(good, '0.7.27-android.477').ok).toBe(false);
});
