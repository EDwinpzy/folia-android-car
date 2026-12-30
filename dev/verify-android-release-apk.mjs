#!/usr/bin/env node
// Verifies that a car release APK is signed with the official Folia release certificate and not a debug key.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const EXPECTED_RELEASE_CERT_SHA256 = 'afcd43873b92b72e05d48ca5403b78771d8fb41fd4e320e2cf6e8d21c8adbade';
export const EXPECTED_PACKAGE_NAME = 'top.izuna.foliamajor';

const DEFAULT_APK = 'android/app/build/outputs/apk/release/app-release.apk';

export const verifyApksignerOutput = (output) => {
    const text = String(output || '');
    if (/CN=Android Debug/i.test(text)) {
        return { ok: false, reason: 'APK is signed with Android Debug certificate; refusing release.' };
    }
    const match = text.match(/Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F]{64})/);
    if (!match) {
        return { ok: false, reason: 'Unable to parse Signer #1 SHA-256 digest from apksigner output.' };
    }
    const digest = match[1].toLowerCase();
    if (digest !== EXPECTED_RELEASE_CERT_SHA256) {
        return {
            ok: false,
            reason: `Unexpected signing certificate SHA-256: ${digest} (expected ${EXPECTED_RELEASE_CERT_SHA256}).`,
        };
    }
    return { ok: true, digest };
};

export const verifyBadgingOutput = (output, expectedVersion) => {
    const text = String(output || '');
    const pkgMatch = text.match(/package:\s+name='([^']+)'\s+versionCode='(\d+)'\s+versionName='([^']+)'/);
    if (!pkgMatch) {
        return { ok: false, reason: 'Unable to parse package/version metadata from aapt2 output.' };
    }
    const [, packageName, versionCode, versionName] = pkgMatch;
    if (packageName !== EXPECTED_PACKAGE_NAME) {
        return { ok: false, reason: `Unexpected package name: ${packageName} (expected ${EXPECTED_PACKAGE_NAME}).` };
    }
    if (expectedVersion && versionName !== expectedVersion) {
        return { ok: false, reason: `APK versionName (${versionName}) does not match package.json (${expectedVersion}).` };
    }
    if (/\bapplication-debuggable\b/.test(text)) {
        return { ok: false, reason: 'APK has application-debuggable enabled; refusing release.' };
    }
    return { ok: true, packageName, versionCode: Number(versionCode), versionName };
};

const findBuildTool = (toolName) => {
    const candidates = [
        process.env.ANDROID_HOME,
        process.env.ANDROID_SDK_ROOT,
        process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : '',
    ].filter(Boolean);
    const exeName = process.platform === 'win32'
        ? (toolName === 'apksigner' ? 'apksigner.bat' : `${toolName}.exe`)
        : toolName;
    for (const sdkRoot of candidates) {
        const buildToolsDir = join(sdkRoot, 'build-tools');
        if (!existsSync(buildToolsDir)) continue;
        const versions = readdirSync(buildToolsDir).sort().reverse();
        for (const version of versions) {
            const candidate = join(buildToolsDir, version, exeName);
            if (existsSync(candidate)) return candidate;
        }
    }
    return null;
};

const runTool = (toolPath, args) => {
    if (process.platform === 'win32' && toolPath.toLowerCase().endsWith('.bat')) {
        return execFileSync('cmd.exe', ['/d', '/s', '/c', toolPath, ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
    }
    return execFileSync(toolPath, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    });
};

const parseArgs = (argv) => {
    let apk = DEFAULT_APK;
    let emitDir = '';
    for (let index = 0; index < argv.length; index += 1) {
        if (argv[index] === '--apk' && argv[index + 1]) {
            apk = argv[index + 1];
            index += 1;
        } else if (argv[index] === '--emit-release-assets' && argv[index + 1]) {
            emitDir = argv[index + 1];
            index += 1;
        }
    }
    return { apk, emitDir };
};

const main = () => {
    const { apk, emitDir } = parseArgs(process.argv.slice(2));
    const apkPath = resolve(apk);
    if (!existsSync(apkPath)) {
        console.error(`[verify-android-release] APK not found: ${apkPath}`);
        process.exit(1);
    }
    const lowerName = basename(apkPath).toLowerCase();
    if (lowerName.includes('debug') || lowerName.includes('unsigned')) {
        console.error(`[verify-android-release] Refusing debug/unsigned APK filename: ${apkPath}`);
        process.exit(1);
    }
    const apksigner = findBuildTool('apksigner');
    if (!apksigner) {
        console.error('[verify-android-release] apksigner not found; set ANDROID_HOME or ANDROID_SDK_ROOT.');
        process.exit(1);
    }
    let signerOut;
    try {
        signerOut = runTool(apksigner, ['verify', '--print-certs', apkPath]);
    } catch (error) {
        console.error('[verify-android-release] apksigner verification failed:', error?.stderr || error?.message || error);
        process.exit(1);
    }
    const certResult = verifyApksignerOutput(signerOut);
    if (!certResult.ok) {
        console.error(`[verify-android-release] ❌ ${certResult.reason}`);
        process.exit(1);
    }

    const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
    const expectedVersion = String(pkg.version || '');
    const aapt2 = findBuildTool('aapt2');
    if (!aapt2) {
        console.error('[verify-android-release] aapt2 not found; set ANDROID_HOME or ANDROID_SDK_ROOT.');
        process.exit(1);
    }
    let versionCode = null;
    const badgingOut = runTool(aapt2, ['dump', 'badging', apkPath]);
    const badgingResult = verifyBadgingOutput(badgingOut, expectedVersion);
    if (!badgingResult.ok) {
        console.error(`[verify-android-release] ❌ ${badgingResult.reason}`);
        process.exit(1);
    }
    versionCode = badgingResult.versionCode;

    const sha256 = createHash('sha256').update(readFileSync(apkPath)).digest('hex');
    console.log(`[verify-android-release] ✅ ${apkPath}`);
    console.log(`[verify-android-release]    cert SHA-256: ${certResult.digest}`);
    if (versionCode !== null) {
        console.log(`[verify-android-release]    version: ${expectedVersion} (versionCode ${versionCode})`);
    }
    console.log(`[verify-android-release]    APK SHA-256:  ${sha256}`);

    if (emitDir) {
        const outDir = resolve(emitDir);
        mkdirSync(outDir, { recursive: true });
        const assetName = `Folia-Car-${expectedVersion}.apk`;
        const assetPath = join(outDir, assetName);
        const sidecarPath = join(outDir, `${assetName}.sha256`);
        copyFileSync(apkPath, assetPath);
        writeFileSync(sidecarPath, `${sha256}  ${assetName}\n`, 'utf8');
        console.log(`[verify-android-release] ✅ Emitted ${assetPath}`);
        console.log(`[verify-android-release] ✅ Emitted ${sidecarPath}`);
    }
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main();
}
