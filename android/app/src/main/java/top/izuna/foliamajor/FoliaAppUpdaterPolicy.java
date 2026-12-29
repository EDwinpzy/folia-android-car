package top.izuna.foliamajor;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure rules for car self-update: which GitHub tags count, how versions compare, and which
 * download hosts are trusted. Kept free of Android imports so JVM unit tests can exercise them.
 */
final class FoliaAppUpdaterPolicy {
    static final String OWNER = "EDwinpzy";
    static final String REPO = "folia-android-car";
    static final String RELEASES_ATOM =
        "https://github.com/" + OWNER + "/" + REPO + "/releases.atom";
    // Public GitHub proxies used when github.com is unreachable from mainland China car networks.
    static final List<String> MIRROR_PREFIXES = Arrays.asList(
        "https://gh-proxy.com/",
        "https://edgeone.gh-proxy.com/",
        "https://ghproxy.net/",
        "https://ghfast.top/"
    );
    private static final List<String> TRUSTED_MIRROR_HOSTS = Arrays.asList(
        "gh-proxy.com",
        "edgeone.gh-proxy.com",
        "edgeone.gh-proxy.org",
        "ghproxy.net",
        "ghfast.top"
    );
    private static final String RELEASE_DOWNLOAD_PREFIX = "/" + OWNER + "/" + REPO + "/releases/download/";
    // Car releases carry an -android.N build tag; plain vA.B.C tags belong to desktop releases.
    private static final Pattern TAG_PATTERN = Pattern.compile("^v?(\\d+)\\.(\\d+)\\.(\\d+)-android\\.(\\d+)$");
    private static final Pattern APK_NAME_PATTERN = Pattern.compile("^Folia-Car-[^/\\\\]+\\.apk$");

    static final class Version {
        final int major;
        final int minor;
        final int patch;
        final int build;

        Version(int major, int minor, int patch, int build) {
            this.major = major;
            this.minor = minor;
            this.patch = patch;
            this.build = build;
        }

        /** Positive when this version is newer than other. */
        int compareTo(Version other) {
            if (major != other.major) return Integer.compare(major, other.major);
            if (minor != other.minor) return Integer.compare(minor, other.minor);
            if (patch != other.patch) return Integer.compare(patch, other.patch);
            return Integer.compare(build, other.build);
        }
    }

    private FoliaAppUpdaterPolicy() {}

    static final class AtomRelease {
        final String tag;
        final Version version;
        final String notes;

        AtomRelease(String tag, Version version, String notes) {
            this.tag = tag;
            this.version = version;
            this.notes = notes;
        }
    }

    private static final Pattern ENTRY_PATTERN = Pattern.compile("<entry>([\\s\\S]*?)</entry>");
    private static final Pattern TAG_LINK_PATTERN = Pattern.compile("releases/tag/([A-Za-z0-9._-]+)");
    private static final Pattern CONTENT_PATTERN = Pattern.compile("<content[^>]*>([\\s\\S]*?)</content>");

    /** Parse Atom release entries without any XML parser, avoiding Android XML feature limits and XXE. */
    static List<AtomRelease> parseAtomReleases(String xml) {
        List<AtomRelease> out = new ArrayList<>();
        if (xml == null || !xml.contains("<feed")) return out;
        // Strip anything outside <entry> blocks so feed-level metadata cannot be misread.
        Matcher entryMatcher = ENTRY_PATTERN.matcher(xml);
        while (entryMatcher.find()) {
            String entry = entryMatcher.group(1);
            Matcher tagMatcher = TAG_LINK_PATTERN.matcher(entry);
            if (!tagMatcher.find()) continue;
            String tag = tagMatcher.group(1);
            Version version = parseTag(tag);
            if (version == null) continue;
            String notes = "";
            Matcher contentMatcher = CONTENT_PATTERN.matcher(entry);
            if (contentMatcher.find()) {
                notes = contentMatcher.group(1)
                    .replace("&lt;", "<").replace("&gt;", ">")
                    .replace("&quot;", "\"").replace("&amp;", "&").replace("&#39;", "'");
            }
            out.add(new AtomRelease(tag, version, notes));
        }
        return out;
    }

    /** Standard release asset URL derived from a verified tag on the official repo. */
    static String assetDownloadUrl(String tag, String versionName) {
        return "https://github.com/" + OWNER + "/" + REPO + "/releases/download/"
            + tag + "/Folia-Car-" + versionName + ".apk";
    }

    static String shaSidecarUrl(String tag, String versionName) {
        return assetDownloadUrl(tag, versionName) + ".sha256";
    }

    static List<String> mirrorUrls(String githubUrl) {
        List<String> urls = new ArrayList<>();
        if (githubUrl == null || !githubUrl.startsWith("https://github.com/")) return urls;
        for (String prefix : MIRROR_PREFIXES) urls.add(prefix + githubUrl);
        return urls;
    }

    static List<String> metadataUrls(String githubUrl) {
        List<String> urls = new ArrayList<>();
        if (githubUrl == null || !githubUrl.startsWith("https://github.com/")) return urls;
        urls.add(githubUrl);
        urls.addAll(mirrorUrls(githubUrl));
        return urls;
    }

    /** Only car stable tags (vA.B.C or vA.B.C-android.N) qualify; beta/limo nightly tags never do. */
    static Version parseTag(String tag) {
        if (tag == null) return null;
        Matcher matcher = TAG_PATTERN.matcher(tag.trim());
        if (!matcher.matches()) return null;
        try {
            if (matcher.group(4) == null) return null;
            return new Version(
                Integer.parseInt(matcher.group(1)),
                Integer.parseInt(matcher.group(2)),
                Integer.parseInt(matcher.group(3)),
                matcher.group(4) == null ? 0 : Integer.parseInt(matcher.group(4))
            );
        } catch (NumberFormatException error) {
            return null;
        }
    }

    static boolean isCarApkAsset(String name) {
        return name != null && APK_NAME_PATTERN.matcher(name).matches();
    }

    static boolean isTrustedDownloadUrl(String url) {
        if (url == null) return false;
        try {
            java.net.URI uri = new java.net.URI(url);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getUserInfo() != null) return false;
            String host = uri.getHost();
            if (host == null) return false;
            String lower = host.toLowerCase(Locale.US);
            String path = uri.getPath() == null ? "" : uri.getPath();
            if (path.contains("..") || path.contains("%")) return false;
            String releasePath;
            if (TRUSTED_MIRROR_HOSTS.contains(lower)) {
                releasePath = unwrapMirrorPath(path);
            } else if ("github.com".equals(lower)) {
                if (path.contains("//")) return false;
                releasePath = path;
            } else if ("objects.githubusercontent.com".equals(lower)
                || "release-assets.githubusercontent.com".equals(lower)
                || "github-releases.githubusercontent.com".equals(lower)) {
                return true;
            } else {
                return false;
            }
            return releasePath != null && isTrustedReleaseAssetPath(releasePath);
        } catch (Exception error) {
            return false;
        }
    }

    // A mirror URL carries the GitHub URL after its own authority, e.g. /https:/github.com/... or /https://github.com/...
    private static String unwrapMirrorPath(String mirrorPath) {
        String trimmed = mirrorPath.startsWith("/") ? mirrorPath.substring(1) : mirrorPath;
        if (trimmed.startsWith("https:/") && !trimmed.startsWith("https://")) {
            trimmed = "https://" + trimmed.substring("https:/".length());
        }
        try {
            java.net.URI inner = new java.net.URI(trimmed);
            if (!"https".equalsIgnoreCase(inner.getScheme()) || inner.getUserInfo() != null) return null;
            if (!"github.com".equalsIgnoreCase(inner.getHost())) return null;
            return inner.getPath();
        } catch (Exception error) {
            return null;
        }
    }

    private static boolean isTrustedReleaseAssetPath(String path) {
        if (!path.startsWith(RELEASE_DOWNLOAD_PREFIX)) return false;
        if (!path.endsWith(".apk") && !path.endsWith(".apk.sha256")) return false;
        String rest = path.substring(RELEASE_DOWNLOAD_PREFIX.length());
        return rest.split("/", -1).length == 2 && rest.split("/", -1)[0].length() > 0;
    }

    /** Metadata URL check for releases.atom on GitHub or a trusted mirror host. */
    static boolean isTrustedMetadataUrl(String url) {
        if (RELEASES_ATOM.equals(url)) return true;
        if (url == null) return false;
        try {
            java.net.URI uri = new java.net.URI(url);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getUserInfo() != null) return false;
            String host = uri.getHost();
            if (host == null || !TRUSTED_MIRROR_HOSTS.contains(host.toLowerCase(Locale.US))) return false;
            String path = uri.getPath() == null ? "" : uri.getPath();
            if (path.contains("..") || path.contains("%")) return false;
            String unwrapped = unwrapMirrorPath(path);
            return ("/" + OWNER + "/" + REPO + "/releases.atom").equals(unwrapped);
        } catch (Exception error) {
            return false;
        }
    }

    /** GitHub asset digest looks like "sha256:<64 hex>"; returns lowercase hex or null. */
    static String parseSha256Digest(String digest) {
        if (digest == null) return null;
        String trimmed = digest.trim().toLowerCase(java.util.Locale.US);
        if (!trimmed.startsWith("sha256:")) return null;
        String hex = trimmed.substring(7);
        return hex.matches("[0-9a-f]{64}") ? hex : null;
    }

    /** Parse a .sha256 sidecar file into a lowercase 64-char hex digest, or null when malformed. */
    static String parseSha256Sidecar(String body) {
        if (body == null) return null;
        String trimmed = body.trim();
        if (trimmed.isEmpty()) return null;
        String firstToken = trimmed.split("\\s+")[0];
        if (firstToken.matches("(?i)[0-9a-f]{64}")) return firstToken.toLowerCase(Locale.US);
        return parseSha256Digest(firstToken);
    }

    /** Classify a raw exception message into a stable error code mapped to i18n on the web side. */
    static String classifyErrorCode(String rawMessage, boolean download) {
        if (isKnownErrorCode(rawMessage)) return rawMessage;
        if (rawMessage == null || rawMessage.trim().isEmpty()) return download ? "download_generic" : "generic";
        String lower = rawMessage.toLowerCase(Locale.US);
        if (lower.contains("timed out") || lower.contains("timeout")) {
            return download ? "download_timeout" : "timeout";
        }
        if (lower.contains("unable to resolve host") || lower.contains("unknownhost")) {
            return "dns";
        }
        if (lower.contains("failed to connect") || lower.contains("socket closed")
            || lower.contains("connection reset") || lower.contains("refused") || lower.contains("network is unreachable")) {
            return "network";
        }
        if (lower.contains("http ") || lower.startsWith("http ")) {
            return "http";
        }
        return download ? "download_generic" : "generic";
    }

    static boolean isKnownErrorCode(String value) {
        if (value == null) return false;
        switch (value) {
            case "timeout":
            case "download_timeout":
            case "dns":
            case "network":
            case "http":
            case "generic":
            case "download_generic":
            case "checksum_mismatch":
            case "signature_mismatch":
            case "package_mismatch":
            case "version_too_low":
            case "installer_unavailable":
            case "share_failed":
                return true;
            default:
                return false;
        }
    }
}
