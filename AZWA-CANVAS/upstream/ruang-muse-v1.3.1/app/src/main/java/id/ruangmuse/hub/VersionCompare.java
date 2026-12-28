package id.ruangmuse.hub;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;

/**
 * Pure semantic/numeric version comparison, strict GitHub release URL allowlist,
 * bounded stream reader with absolute deadline, and native update check cooldown.
 */
final class VersionCompare {
    static final String RELEASES_BASE = "https://github.com/yonschpnks/ruang-muse/releases";
    static final String RELEASES_LATEST_URL = RELEASES_BASE + "/latest";
    static final String API_LATEST_URL = "https://api.github.com/repos/yonschpnks/ruang-muse/releases/latest";
    static final long UPDATE_TOTAL_DEADLINE_MS = 20_000L;
    static final long UPDATE_COOLDOWN_MS = 15_000L;

    /**
     * Strict allowlist for GitHub release page suffixes:
     * - "" (releases root)
     * - "/latest"
     * - "/tag/<safe-tag>" with ASCII alnum / ._+- only (no %, ?, #, \, .., or extra segments)
     */
    private static final Pattern SAFE_RELEASE_SUFFIX = Pattern.compile(
        "^(?:|/latest|/tag/[A-Za-z0-9][A-Za-z0-9._+-]{0,63})$"
    );

    static final class Parsed {
        final int[] core;
        final String[] prerelease;
        final String normalized;

        Parsed(int[] core, String[] prerelease, String normalized) {
            this.core = core;
            this.prerelease = prerelease;
            this.normalized = normalized;
        }
    }

    static final class UpdateCooldown {
        private final long cooldownMs;
        private long lastAttemptMs = Long.MIN_VALUE;

        UpdateCooldown(long cooldownMs) {
            this.cooldownMs = cooldownMs;
        }

        synchronized long tryBegin(long nowMs) {
            if (lastAttemptMs != Long.MIN_VALUE) {
                long elapsed = nowMs - lastAttemptMs;
                if (elapsed >= 0 && elapsed < cooldownMs) {
                    return cooldownMs - elapsed;
                }
            }
            lastAttemptMs = nowMs;
            return 0L;
        }
    }

    private VersionCompare() {}

    static Parsed parse(String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        if (s.isEmpty() || s.length() > 64) return null;
        if (s.charAt(0) == 'v' || s.charAt(0) == 'V') {
            s = s.substring(1);
        }
        if (s.isEmpty()) return null;

        int plus = s.indexOf('+');
        if (plus >= 0) {
            String build = s.substring(plus + 1);
            if (build.isEmpty() || !isBuildTokenValid(build)) return null;
            s = s.substring(0, plus);
        }
        if (s.isEmpty()) return null;

        String corePart = s;
        String prePart = null;
        int dash = s.indexOf('-');
        if (dash >= 0) {
            corePart = s.substring(0, dash);
            prePart = s.substring(dash + 1);
            if (prePart.isEmpty()) return null;
        }
        String[] coreTokens = corePart.split("\\.", -1);
        if (coreTokens.length < 1 || coreTokens.length > 5) return null;
        int[] core = new int[coreTokens.length];
        for (int i = 0; i < coreTokens.length; i++) {
            String tok = coreTokens[i];
            if (tok.isEmpty() || tok.length() > 9) return null;
            int val = 0;
            for (int j = 0; j < tok.length(); j++) {
                char c = tok.charAt(j);
                if (c < '0' || c > '9') return null;
                val = val * 10 + (c - '0');
            }
            core[i] = val;
        }

        String[] prerelease = null;
        if (prePart != null) {
            prerelease = prePart.split("\\.", -1);
            if (prerelease.length > 8) return null;
            for (String id : prerelease) {
                if (id.isEmpty() || !isIdentValid(id)) return null;
            }
        }
        return new Parsed(core, prerelease, s);
    }

    private static boolean isIdentValid(String id) {
        for (int i = 0; i < id.length(); i++) {
            char c = id.charAt(i);
            boolean ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '-';
            if (!ok) return false;
        }
        return true;
    }

    private static boolean isBuildTokenValid(String build) {
        String[] parts = build.split("\\.", -1);
        for (String p : parts) {
            if (p.isEmpty() || !isIdentValid(p)) return false;
        }
        return true;
    }

    static String normalize(String raw) {
        Parsed p = parse(raw);
        return p == null ? null : p.normalized;
    }

    static int compare(String a, String b) {
        Parsed pa = parse(a);
        Parsed pb = parse(b);
        if (pa == null || pb == null) {
            throw new IllegalArgumentException("Format versi tidak valid.");
        }
        int len = Math.max(pa.core.length, pb.core.length);
        for (int i = 0; i < len; i++) {
            int va = i < pa.core.length ? pa.core[i] : 0;
            int vb = i < pb.core.length ? pb.core[i] : 0;
            if (va != vb) return Integer.compare(va, vb);
        }
        if (pa.prerelease == null && pb.prerelease == null) return 0;
        if (pa.prerelease == null) return 1;
        if (pb.prerelease == null) return -1;
        int min = Math.min(pa.prerelease.length, pb.prerelease.length);
        for (int i = 0; i < min; i++) {
            int cmp = comparePrereleaseId(pa.prerelease[i], pb.prerelease[i]);
            if (cmp != 0) return cmp;
        }
        return Integer.compare(pa.prerelease.length, pb.prerelease.length);
    }

    private static int comparePrereleaseId(String a, String b) {
        boolean numA = isDigits(a);
        boolean numB = isDigits(b);
        if (numA && numB) {
            String na = stripLeadingZeros(a);
            String nb = stripLeadingZeros(b);
            if (na.length() != nb.length()) return Integer.compare(na.length(), nb.length());
            return na.compareTo(nb);
        }
        if (numA) return -1;
        if (numB) return 1;
        return a.toLowerCase(Locale.ROOT).compareTo(b.toLowerCase(Locale.ROOT));
    }

    private static boolean isDigits(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < '0' || c > '9') return false;
        }
        return !s.isEmpty();
    }

    private static String stripLeadingZeros(String s) {
        int i = 0;
        while (i < s.length() - 1 && s.charAt(i) == '0') i++;
        return s.substring(i);
    }

    static boolean isNewer(String latestTag, String currentVersion) {
        return compare(latestTag, currentVersion) > 0;
    }

    static boolean isSafeReleaseUrl(String url) {
        if (url == null || url.isEmpty() || url.length() > 300) return false;
        if (!url.startsWith(RELEASES_BASE)) return false;
        String suffix = url.substring(RELEASES_BASE.length());
        if (suffix.contains("..")) return false;
        return SAFE_RELEASE_SUFFIX.matcher(suffix).matches();
    }

    static String safeReleaseUrlOrFallback(String url) {
        return isSafeReleaseUrl(url) ? url : RELEASES_LATEST_URL;
    }

    static long remainingMillis(long deadlineNanos, LongSupplier nanoClock) {
        long remNanos = deadlineNanos - nanoClock.getAsLong();
        return remNanos <= 0L ? 0L : (remNanos + 999_999L) / 1_000_000L;
    }

    /**
     * Reads UTF-8 text from a stream with both a byte cap and an absolute monotonic
     * deadline to defeat slow-drip responses.
     */
    static String readStreamBoundedWithDeadline(InputStream in, int maxBytes,
                                                long deadlineNanos, LongSupplier nanoClock)
            throws IOException {
        if (in == null) throw new IOException("Respons kosong.");
        try (InputStream stream = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            while (true) {
                if (nanoClock.getAsLong() > deadlineNanos) {
                    throw new SocketTimeoutException("Total read deadline exceeded");
                }
                int n = stream.read(buf);
                if (nanoClock.getAsLong() > deadlineNanos) {
                    throw new SocketTimeoutException("Total read deadline exceeded");
                }
                if (n == -1) break;
                total += n;
                if (total > maxBytes) {
                    throw new IOException("Respons melebihi batas ukuran.");
                }
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
