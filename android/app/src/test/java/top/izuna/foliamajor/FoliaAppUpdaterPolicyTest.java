package top.izuna.foliamajor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class FoliaAppUpdaterPolicyTest {

    @Test
    public void carReleaseTagsCompareByMajorMinorPatchAndAndroidBuild() {
        FoliaAppUpdaterPolicy.Version a = FoliaAppUpdaterPolicy.parseTag("v0.7.27-android.456");
        FoliaAppUpdaterPolicy.Version b = FoliaAppUpdaterPolicy.parseTag("v0.7.27-android.457");
        FoliaAppUpdaterPolicy.Version plain = FoliaAppUpdaterPolicy.parseTag("v0.7.28-android.1");
        assertEquals(0, a.compareTo(a));
        assertTrue(b.compareTo(a) > 0);
        assertTrue(plain.compareTo(b) > 0);
        FoliaAppUpdaterPolicy.Version bare = FoliaAppUpdaterPolicy.parseTag("0.7.27-android.456");
        assertEquals(a, bare == null ? null : a);
    }

    @Test
    public void nightlyDesktopAndMalformedTagsAreIgnored() {
        assertNull(FoliaAppUpdaterPolicy.parseTag("limo"));
        assertNull(FoliaAppUpdaterPolicy.parseTag("v0.7.27-beta.1798448355"));
        assertNull(FoliaAppUpdaterPolicy.parseTag("v0.8.0"));
        assertNull(FoliaAppUpdaterPolicy.parseTag("models-v1"));
        assertNull(FoliaAppUpdaterPolicy.parseTag(null));
        assertNull(FoliaAppUpdaterPolicy.parseTag("v999999999999999999999.1.1"));
    }

    @Test
    public void downloadUrlsAreRestrictedToOfficialReleaseHostsAndPaths() {
        assertTrue(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "https://github.com/EDwinpzy/folia-android-car/releases/download/v0.7.27-android.457/Folia-Car.apk"));
        assertTrue(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "https://github.com/EDwinpzy/folia-android-car/releases/download/v0.7.27-android.457/Folia-Car.apk.sha256"));
        assertTrue(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "https://release-assets.githubusercontent.com/github-production-release-asset/1/2?token=x"));
        assertFalse(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "http://github.com/EDwinpzy/folia-android-car/releases/download/v1.0.0/a.apk"));
        assertFalse(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "https://github.com/EDwinpzy/folia-android-car/releases/download/../evil.apk"));
        assertFalse(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "https://github.com/other/repo/releases/download/v1.0.0/a.apk"));
        assertFalse(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "https://evil.example.com/EDwinpzy/folia-android-car/releases/download/v1.0.0/a.apk"));
        assertFalse(FoliaAppUpdaterPolicy.isTrustedDownloadUrl(
            "https://user:pass@github.com/EDwinpzy/folia-android-car/releases/download/v1.0.0/a.apk"));
    }

    @Test
    public void sha256DigestAndApkAssetNamesAreValidatedStrictly() {
        String hex = "2504a2039ede558e3bc074db681cac34d69c1d428b554c06aece685fa0d5398c";
        assertEquals(hex, FoliaAppUpdaterPolicy.parseSha256Digest("sha256:" + hex.toUpperCase()));
        assertNull(FoliaAppUpdaterPolicy.parseSha256Digest("sha1:" + hex));
        assertNull(FoliaAppUpdaterPolicy.parseSha256Digest("sha256:short"));
        assertTrue(FoliaAppUpdaterPolicy.isCarApkAsset("Folia-Car-0.7.27-android.457.apk"));
        assertFalse(FoliaAppUpdaterPolicy.isCarApkAsset("folia-debug.apk"));
        assertFalse(FoliaAppUpdaterPolicy.isCarApkAsset("../Folia-Car-evil.apk"));
    }

    @Test
    public void atomParserExtractsOnlyValidCarReleaseEntriesWithoutXmlParser() {
        String xml = "<feed><title>feed</title><entry><id>tag:github.com,2008:Repository/1/v0.7.27-android.459</id>"
            + "<link rel=\"alternate\" type=\"text/html\" href=\"https://github.com/EDwinpzy/folia-android-car/releases/tag/v0.7.27-android.459\"/>"
            + "<content type=\"html\">&lt;p&gt;New build&lt;/p&gt;</content></entry>"
            + "<entry><link href=\"https://github.com/EDwinpzy/folia-android-car/releases/tag/limo\"/></entry>"
            + "<entry><link href=\"https://github.com/EDwinpzy/folia-android-car/releases/tag/v0.7.26-android.450\"/></entry></feed>";
        java.util.List<FoliaAppUpdaterPolicy.AtomRelease> releases = FoliaAppUpdaterPolicy.parseAtomReleases(xml);
        assertEquals(2, releases.size());
        assertEquals("v0.7.27-android.459", releases.get(0).tag);
        assertEquals("<p>New build</p>", releases.get(0).notes);
        assertEquals("v0.7.26-android.450", releases.get(1).tag);
    }
}
