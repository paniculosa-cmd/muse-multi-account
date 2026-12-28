package id.ruangmuse.hub;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Pure download URL classification, redirect/cookie policy, rate limiting,
 * Content-Disposition parsing, UTF-8-safe filename sanitization, executable
 * warnings, and data: URL preflight/decoding logic.
 */
final class DownloadPolicy {
    static final long MAX_HTTP_DOWNLOAD_BYTES = 100L * 1024 * 1024;
    static final int MAX_LOCAL_DOWNLOAD_BYTES = 20 * 1024 * 1024;
    static final int MAX_HTTP_REDIRECTS = 5;
    static final int MAX_FILENAME_LENGTH = 120;
    static final int MAX_FILENAME_UTF8_BYTES = 200;
    static final long CANCEL_COOLDOWN_MS = 30_000L;
    static final long RATE_WINDOW_MS = 60_000L;
    static final int MAX_DIALOGS_PER_MINUTE = 5;
    private static final int MAX_DATA_URL_HEADER_CHARS = 256;

    private static final String DEFAULT_BASENAME = "unduhan";
    private static final Pattern SAFE_EXT = Pattern.compile("^[a-zA-Z0-9]{1,10}$");
    private static final Set<String> RESERVED_NAMES = Set.of(
        "CON", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"
    );
    private static final Set<String> DANGEROUS_EXECUTABLE_EXTS = Set.of(
        "apk", "apks", "xapk", "aab",
        "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif",
        "sh", "bash", "zsh", "ps1", "vbs", "vbe", "js", "jse", "mjs", "wsf", "wsh", "hta", "reg",
        "dex", "jar", "so", "elf", "deb", "rpm", "dmg", "pkg", "appimage"
    );
    private static final Map<String, String> MIME_EXTENSIONS;

    static {
        Map<String, String> m = new HashMap<>();
        m.put("image/png", "png");
        m.put("image/jpeg", "jpg");
        m.put("image/jpg", "jpg");
        m.put("image/webp", "webp");
        m.put("image/gif", "gif");
        m.put("image/svg+xml", "svg");
        m.put("image/bmp", "bmp");
        m.put("image/avif", "avif");
        m.put("application/pdf", "pdf");
        m.put("application/zip", "zip");
        m.put("application/x-zip-compressed", "zip");
        m.put("application/gzip", "gz");
        m.put("application/x-tar", "tar");
        m.put("application/json", "json");
        m.put("application/xml", "xml");
        m.put("text/plain", "txt");
        m.put("text/markdown", "md");
        m.put("text/csv", "csv");
        m.put("text/html", "html");
        m.put("text/css", "css");
        m.put("text/javascript", "js");
        m.put("application/javascript", "js");
        m.put("text/xml", "xml");
        m.put("application/msword", "doc");
        m.put("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx");
        m.put("application/vnd.ms-excel", "xls");
        m.put("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx");
        m.put("application/vnd.ms-powerpoint", "ppt");
        m.put("application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx");
        m.put("application/vnd.oasis.opendocument.text", "odt");
        m.put("application/vnd.oasis.opendocument.spreadsheet", "ods");
        m.put("audio/mpeg", "mp3");
        m.put("audio/wav", "wav");
        m.put("audio/ogg", "ogg");
        m.put("audio/mp4", "m4a");
        m.put("audio/webm", "weba");
        m.put("video/mp4", "mp4");
        m.put("video/webm", "webm");
        m.put("video/quicktime", "mov");
        m.put("application/vnd.android.package-archive", "apk");
        MIME_EXTENSIONS = Collections.unmodifiableMap(m);
    }

    enum SchemeKind {
        HTTPS,
        HTTP,
        BLOB,
        DATA,
        UNSUPPORTED
    }

    enum RedirectAction {
        FOLLOW_WITH_COOKIE,
        FOLLOW_STRIP_COOKIE,
        REJECT_DOWNGRADE,
        REJECT_UNSAFE
    }

    static final class RedirectDecision {
        final RedirectAction action;
        final String resolvedUrl;
        final String reason;

        RedirectDecision(RedirectAction action, String resolvedUrl, String reason) {
            this.action = action;
            this.resolvedUrl = resolvedUrl;
            this.reason = reason;
        }
    }

    static final class DataUrlPreflight {
        final String mimeType;
        final boolean base64;
        final int payloadStart;

        DataUrlPreflight(String mimeType, boolean base64, int payloadStart) {
            this.mimeType = mimeType;
            this.base64 = base64;
            this.payloadStart = payloadStart;
        }
    }

    static final class DataUrl {
        final String mimeType;
        final byte[] bytes;

        DataUrl(String mimeType, byte[] bytes) {
            this.mimeType = mimeType;
            this.bytes = bytes;
        }
    }

    /**
     * Per-session rate limiter preventing web pages from spamming download dialogs.
     */
    static final class DialogRateLimiter {
        enum Status {
            ALLOWED,
            COOLDOWN,
            RATE_LIMITED
        }

        static final class Result {
            final Status status;
            final long retryAfterSeconds;

            Result(Status status, long retryAfterSeconds) {
                this.status = status;
                this.retryAfterSeconds = retryAfterSeconds;
            }
        }

        private static final class SessionState {
            long cooldownUntilMs;
            final Deque<Long> recentTimestamps = new ArrayDeque<>();
        }

        private final Map<String, SessionState> states = new HashMap<>();

        synchronized Result tryAcquire(String sessionKey, long nowMs) {
            String key = sessionKey == null ? "" : sessionKey;
            SessionState st = states.computeIfAbsent(key, k -> new SessionState());
            if (nowMs < st.cooldownUntilMs) {
                long rem = Math.max(1L, (st.cooldownUntilMs - nowMs + 999L) / 1000L);
                return new Result(Status.COOLDOWN, rem);
            }
            long cutoff = nowMs - RATE_WINDOW_MS;
            while (!st.recentTimestamps.isEmpty() && st.recentTimestamps.peekFirst() <= cutoff) {
                st.recentTimestamps.removeFirst();
            }
            if (st.recentTimestamps.size() >= MAX_DIALOGS_PER_MINUTE) {
                long oldest = st.recentTimestamps.peekFirst();
                long rem = Math.max(1L, ((oldest + RATE_WINDOW_MS) - nowMs + 999L) / 1000L);
                return new Result(Status.RATE_LIMITED, rem);
            }
            st.recentTimestamps.addLast(nowMs);
            return new Result(Status.ALLOWED, 0L);
        }

        synchronized void recordCancel(String sessionKey, long nowMs) {
            String key = sessionKey == null ? "" : sessionKey;
            SessionState st = states.computeIfAbsent(key, k -> new SessionState());
            st.cooldownUntilMs = Math.max(st.cooldownUntilMs, nowMs + CANCEL_COOLDOWN_MS);
        }

        synchronized void clearSession(String sessionKey) {
            if (sessionKey != null) states.remove(sessionKey);
        }

        synchronized void clearAll() {
            states.clear();
        }
    }

    private DownloadPolicy() {}

    static SchemeKind classifyScheme(String url) {
        if (url == null) return SchemeKind.UNSUPPORTED;
        String trimmed = url.trim();
        int colon = trimmed.indexOf(':');
        if (colon <= 0) return SchemeKind.UNSUPPORTED;
        String scheme = trimmed.substring(0, colon).toLowerCase(Locale.ROOT);
        if ("https".equals(scheme) || "http".equals(scheme)) {
            if (!isValidHttpLikeUrl(trimmed)) return SchemeKind.UNSUPPORTED;
            return "https".equals(scheme) ? SchemeKind.HTTPS : SchemeKind.HTTP;
        }
        if ("blob".equals(scheme)) {
            String inner = trimmed.substring(5);
            if (!isValidHttpLikeUrl(inner)) return SchemeKind.UNSUPPORTED;
            return SchemeKind.BLOB;
        }
        if ("data".equals(scheme)) {
            return trimmed.indexOf(',', 5) > 0 ? SchemeKind.DATA : SchemeKind.UNSUPPORTED;
        }
        return SchemeKind.UNSUPPORTED;
    }

    /**
     * Cookies may ONLY be attached to HTTPS requests matching the exact initial origin
     * (scheme + normalized host + effective port) while cookies remain allowed in the chain.
     * Cookies are NEVER sent over plaintext HTTP or to a different host.
     */
    static boolean shouldSendCookie(String initialUrl, String requestUrl, boolean cookieStillAllowed) {
        if (!cookieStillAllowed) return false;
        if (classifyScheme(initialUrl) != SchemeKind.HTTPS) return false;
        if (classifyScheme(requestUrl) != SchemeKind.HTTPS) return false;
        String initialOrigin = originOf(initialUrl.trim());
        String requestOrigin = originOf(requestUrl.trim());
        return initialOrigin != null && initialOrigin.equals(requestOrigin);
    }

    static String resolveRedirectUrl(String currentUrl, String locationHeader) {
        if (currentUrl == null || locationHeader == null) return null;
        String loc = locationHeader.trim();
        if (loc.isEmpty() || loc.length() > 4096) return null;
        for (int i = 0; i < loc.length(); i++) {
            char c = loc.charAt(i);
            if (c <= 0x20 || c == 0x7f) return null;
        }
        try {
            URI base = URI.create(currentUrl.trim());
            URI resolved = base.resolve(loc);
            String out = resolved.toString();
            SchemeKind kind = classifyScheme(out);
            if (kind != SchemeKind.HTTPS && kind != SchemeKind.HTTP) return null;
            return out;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    /**
     * Evaluates an HTTP redirect during manual download:
     * - Rejects non-HTTP(S) schemes, malformed URLs, or userinfo URLs
     * - Rejects HTTPS -> HTTP downgrade
     * - Allows same-origin HTTPS with Cookie (only if cookie was not already stripped)
     * - Allows cross-host HTTPS (or HTTP -> HTTP) with Cookie stripped
     */
    static RedirectDecision evaluateRedirect(String initialUrl, String currentUrl,
                                             String locationHeader, boolean cookieStillAllowed) {
        String resolved = resolveRedirectUrl(currentUrl, locationHeader);
        if (resolved == null) {
            return new RedirectDecision(
                RedirectAction.REJECT_UNSAFE,
                null,
                "Pengalihan unduhan ke alamat tidak aman ditolak."
            );
        }
        SchemeKind initialKind = classifyScheme(initialUrl);
        SchemeKind currentKind = classifyScheme(currentUrl);
        SchemeKind nextKind = classifyScheme(resolved);
        if ((initialKind == SchemeKind.HTTPS || currentKind == SchemeKind.HTTPS)
            && nextKind == SchemeKind.HTTP) {
            return new RedirectDecision(
                RedirectAction.REJECT_DOWNGRADE,
                null,
                "Unduhan dibatalkan: server mengalihkan dari HTTPS ke HTTP tidak aman."
            );
        }
        if (shouldSendCookie(initialUrl, resolved, cookieStillAllowed)) {
            return new RedirectDecision(RedirectAction.FOLLOW_WITH_COOKIE, resolved, "");
        }
        return new RedirectDecision(RedirectAction.FOLLOW_STRIP_COOKIE, resolved, "");
    }

    static String schemeLabel(String url) {
        if (url == null) return "tidak valid";
        String trimmed = url.trim();
        int colon = trimmed.indexOf(':');
        if (colon <= 0) return "tidak valid";
        String raw = trimmed.substring(0, Math.min(colon, 24)).toLowerCase(Locale.ROOT);
        StringBuilder out = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+' || c == '-' || c == '.') {
                out.append(c);
            }
        }
        return out.length() == 0 ? "tidak valid" : out.toString();
    }

    static boolean isValidHttpLikeUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        for (int i = 0; i < url.length(); i++) {
            char c = url.charAt(i);
            if (c <= 0x20 || c == 0x7f) return false;
        }
        int sep = url.indexOf("://");
        if (sep <= 0) return false;
        String scheme = url.substring(0, sep).toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) return false;
        int authStart = sep + 3;
        int authEnd = url.length();
        for (int i = authStart; i < url.length(); i++) {
            char c = url.charAt(i);
            if (c == '/' || c == '?' || c == '#') {
                authEnd = i;
                break;
            }
        }
        String authority = url.substring(authStart, authEnd);
        if (authority.isEmpty() || authority.contains("@")) return false;
        String host = authority;
        if (authority.startsWith("[")) {
            int close = authority.indexOf(']');
            if (close <= 1) return false;
            host = authority.substring(1, close);
            if (close + 1 < authority.length()) {
                if (authority.charAt(close + 1) != ':' || !isValidPort(authority.substring(close + 2))) {
                    return false;
                }
            }
        } else {
            int colon = authority.lastIndexOf(':');
            if (colon >= 0) {
                host = authority.substring(0, colon);
                if (!isValidPort(authority.substring(colon + 1))) return false;
            }
        }
        return !host.isEmpty() && !host.startsWith(".") && !host.endsWith(".");
    }

    private static boolean isValidPort(String portText) {
        if (portText.isEmpty() || portText.length() > 5) return false;
        int port = 0;
        for (int i = 0; i < portText.length(); i++) {
            char c = portText.charAt(i);
            if (c < '0' || c > '9') return false;
            port = port * 10 + (c - '0');
        }
        return port >= 1 && port <= 65535;
    }

    static boolean isSafeBlobForPage(String blobUrl, String pageUrl) {
        if (classifyScheme(blobUrl) != SchemeKind.BLOB) return false;
        if (pageUrl == null || !isValidHttpLikeUrl(pageUrl)) return false;
        String blobOrigin = originOf(blobUrl.trim().substring(5));
        String pageOrigin = originOf(pageUrl.trim());
        return blobOrigin != null && blobOrigin.equals(pageOrigin);
    }

    static String originOf(String httpUrl) {
        if (!isValidHttpLikeUrl(httpUrl)) return null;
        int sep = httpUrl.indexOf("://");
        String scheme = httpUrl.substring(0, sep).toLowerCase(Locale.ROOT);
        int authStart = sep + 3;
        int authEnd = httpUrl.length();
        for (int i = authStart; i < httpUrl.length(); i++) {
            char c = httpUrl.charAt(i);
            if (c == '/' || c == '?' || c == '#') {
                authEnd = i;
                break;
            }
        }
        String authority = httpUrl.substring(authStart, authEnd).toLowerCase(Locale.ROOT);
        if ("https".equals(scheme) && authority.endsWith(":443")) {
            authority = authority.substring(0, authority.length() - 4);
        } else if ("http".equals(scheme) && authority.endsWith(":80")) {
            authority = authority.substring(0, authority.length() - 3);
        }
        return scheme + "://" + authority;
    }

    static String cleanMimeType(String mimeType) {
        if (mimeType == null) return "";
        String base = mimeType.trim();
        int semi = base.indexOf(';');
        if (semi >= 0) base = base.substring(0, semi).trim();
        base = base.toLowerCase(Locale.ROOT);
        int slash = base.indexOf('/');
        if (slash <= 0 || slash >= base.length() - 1) return "";
        for (int i = 0; i < base.length(); i++) {
            char c = base.charAt(i);
            boolean ok = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                || c == '/' || c == '-' || c == '.' || c == '+' || c == '_';
            if (!ok) return "";
        }
        return base;
    }

    static String extensionForMime(String mimeType) {
        String clean = cleanMimeType(mimeType);
        if (clean.isEmpty()) return null;
        return MIME_EXTENSIONS.get(clean);
    }

    static String parseContentDispositionFilename(String contentDisposition) {
        if (contentDisposition == null || contentDisposition.trim().isEmpty()) return null;
        String starValue = null;
        String plainValue = null;
        int n = contentDisposition.length();
        int i = 0;
        while (i < n && contentDisposition.charAt(i) != ';') i++;
        while (i < n) {
            while (i < n && (contentDisposition.charAt(i) == ';' || Character.isWhitespace(contentDisposition.charAt(i)))) i++;
            if (i >= n) break;
            int nameStart = i;
            while (i < n && contentDisposition.charAt(i) != '=' && contentDisposition.charAt(i) != ';') i++;
            String paramName = contentDisposition.substring(nameStart, i).trim().toLowerCase(Locale.ROOT);
            if (i >= n || contentDisposition.charAt(i) != '=') continue;
            i++;
            while (i < n && Character.isWhitespace(contentDisposition.charAt(i))) i++;
            if (i >= n) break;
            String value;
            if (contentDisposition.charAt(i) == '"') {
                i++;
                StringBuilder sb = new StringBuilder();
                while (i < n) {
                    char c = contentDisposition.charAt(i++);
                    if (c == '\\' && i < n) {
                        sb.append(contentDisposition.charAt(i++));
                    } else if (c == '"') {
                        break;
                    } else {
                        sb.append(c);
                    }
                }
                value = sb.toString();
                while (i < n && contentDisposition.charAt(i) != ';') i++;
            } else {
                int valStart = i;
                while (i < n && contentDisposition.charAt(i) != ';') i++;
                value = contentDisposition.substring(valStart, i).trim();
            }
            if ("filename*".equals(paramName) && starValue == null) {
                starValue = decodeRfc5987(value);
            } else if ("filename".equals(paramName) && plainValue == null) {
                plainValue = value;
            }
        }
        if (starValue != null && !starValue.trim().isEmpty()) return starValue;
        if (plainValue != null && !plainValue.trim().isEmpty()) return plainValue;
        return null;
    }

    private static String decodeRfc5987(String raw) {
        if (raw == null || raw.isEmpty()) return null;
        int firstQuote = raw.indexOf('\'');
        int secondQuote = firstQuote >= 0 ? raw.indexOf('\'', firstQuote + 1) : -1;
        Charset charset = StandardCharsets.UTF_8;
        String encoded = raw;
        if (firstQuote >= 0 && secondQuote > firstQuote) {
            String csName = raw.substring(0, firstQuote).trim();
            if ("iso-8859-1".equalsIgnoreCase(csName) || "latin1".equalsIgnoreCase(csName)) {
                charset = StandardCharsets.ISO_8859_1;
            }
            encoded = raw.substring(secondQuote + 1);
        }
        return percentDecode(encoded, charset);
    }

    static String extractUrlFilename(String url) {
        SchemeKind kind = classifyScheme(url);
        if (kind != SchemeKind.HTTP && kind != SchemeKind.HTTPS) return null;
        String trimmed = url.trim();
        int sep = trimmed.indexOf("://");
        int pathStart = trimmed.indexOf('/', sep + 3);
        if (pathStart < 0) return null;
        int pathEnd = trimmed.length();
        for (int i = pathStart; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c == '?' || c == '#') {
                pathEnd = i;
                break;
            }
        }
        String path = trimmed.substring(pathStart, pathEnd);
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        int lastSlash = path.lastIndexOf('/');
        if (lastSlash < 0 || lastSlash + 1 >= path.length()) return null;
        String segment = path.substring(lastSlash + 1);
        String decoded = percentDecode(segment, StandardCharsets.UTF_8);
        return decoded == null || decoded.trim().isEmpty() ? null : decoded;
    }

    private static String percentDecode(String text, Charset charset) {
        if (text == null) return null;
        ByteArrayOutputStream out = new ByteArrayOutputStream(text.length());
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '%' && i + 2 < text.length()) {
                int hi = hexDigit(text.charAt(i + 1));
                int lo = hexDigit(text.charAt(i + 2));
                if (hi >= 0 && lo >= 0) {
                    out.write((hi << 4) | lo);
                    i += 2;
                    continue;
                }
            }
            byte[] encoded = String.valueOf(c).getBytes(charset);
            out.write(encoded, 0, encoded.length);
        }
        return new String(out.toByteArray(), charset);
    }

    private static int hexDigit(char c) {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    }

    static String resolveFilename(String url, String contentDisposition, String mimeType) {
        String candidate = parseContentDispositionFilename(contentDisposition);
        if (candidate == null) {
            candidate = extractUrlFilename(url);
        }
        return sanitizeFilename(candidate, mimeType);
    }

    static String sanitizeFilename(String rawName, String mimeType) {
        return sanitizeFilename(rawName, mimeType, null);
    }

    static String sanitizeFilename(String rawName, String mimeType, String fallbackExt) {
        String name = extractSafeLeaf(rawName);
        if (name.isEmpty()) {
            name = DEFAULT_BASENAME;
        }
        String stemCheck = name;
        int firstDot = name.indexOf('.');
        if (firstDot > 0) stemCheck = name.substring(0, firstDot);
        if (RESERVED_NAMES.contains(stemCheck.toUpperCase(Locale.ROOT))) {
            name = DEFAULT_BASENAME + "_" + name;
        }
        String ext = extractValidExtension(name);
        if (ext == null) {
            String mapped = extensionForMime(mimeType);
            if (mapped == null && fallbackExt != null && SAFE_EXT.matcher(fallbackExt).matches()) {
                mapped = fallbackExt.toLowerCase(Locale.ROOT);
            }
            if (mapped != null) {
                name = name + "." + mapped;
                ext = mapped;
            }
        }
        if (name.length() > MAX_FILENAME_LENGTH
            || utf8ByteLength(name) > MAX_FILENAME_UTF8_BYTES) {
            if (ext != null && ext.length() <= 10) {
                int suffixLen = ext.length() + 1;
                String base = name.substring(0, name.length() - suffixLen);
                int maxChars = Math.max(1, MAX_FILENAME_LENGTH - suffixLen);
                int maxBytes = Math.max(1, MAX_FILENAME_UTF8_BYTES - suffixLen);
                base = stripEdgeDotsAndSpaces(truncateSafe(base, maxChars, maxBytes));
                if (base.isEmpty()) base = DEFAULT_BASENAME;
                name = base + "." + ext;
            } else {
                name = stripEdgeDotsAndSpaces(truncateSafe(name, MAX_FILENAME_LENGTH, MAX_FILENAME_UTF8_BYTES));
                if (name.isEmpty()) name = DEFAULT_BASENAME;
            }
        }
        return name;
    }

    static boolean isDangerousExecutableExtension(String filename) {
        String ext = extractValidExtension(filename);
        return ext != null && DANGEROUS_EXECUTABLE_EXTS.contains(ext.toLowerCase(Locale.ROOT));
    }

    static int utf8ByteLength(String s) {
        if (s == null) return 0;
        return s.getBytes(StandardCharsets.UTF_8).length;
    }

    /**
     * Truncates a string to fit both maxChars (UTF-16 code units) and maxUtf8Bytes
     * without ever splitting a UTF-16 surrogate pair.
     */
    static String truncateSafe(String s, int maxChars, int maxUtf8Bytes) {
        if (s == null || s.isEmpty() || maxChars <= 0 || maxUtf8Bytes <= 0) return "";
        int chars = 0;
        int bytes = 0;
        int i = 0;
        while (i < s.length()) {
            int cp = s.codePointAt(i);
            int charCount = Character.charCount(cp);
            int cpBytes = utf8BytesForCodePoint(cp);
            if (chars + charCount > maxChars || bytes + cpBytes > maxUtf8Bytes) {
                break;
            }
            chars += charCount;
            bytes += cpBytes;
            i += charCount;
        }
        return s.substring(0, i);
    }

    private static int utf8BytesForCodePoint(int cp) {
        if (cp <= 0x7F) return 1;
        if (cp <= 0x7FF) return 2;
        if (cp <= 0xFFFF) return 3;
        return 4;
    }

    private static String extractSafeLeaf(String rawName) {
        if (rawName == null || rawName.isEmpty()) return "";
        StringBuilder cleaned = new StringBuilder(rawName.length());
        for (int i = 0; i < rawName.length(); ) {
            int cp = rawName.codePointAt(i);
            int count = Character.charCount(cp);
            i += count;
            // Drop lone surrogates, control chars, and bidi/format chars
            if (count == 1 && (Character.isHighSurrogate((char) cp) || Character.isLowSurrogate((char) cp))) {
                continue;
            }
            if (cp < 0x20 || cp == 0x7f) continue;
            if (Character.getType(cp) == Character.FORMAT
                || (cp >= 0x200B && cp <= 0x200F)
                || (cp >= 0x202A && cp <= 0x202E)
                || (cp >= 0x2060 && cp <= 0x206F)
                || cp == 0xFEFF) {
                continue;
            }
            if (cp == '\\') cleaned.append('/');
            else cleaned.appendCodePoint(cp);
        }
        String normalized = cleaned.toString();
        String[] segments = normalized.split("/");
        String leaf = "";
        for (int i = segments.length - 1; i >= 0; i--) {
            String seg = segments[i].trim();
            if (!seg.isEmpty()) {
                leaf = seg;
                break;
            }
        }
        if (leaf.isEmpty() || ".".equals(leaf) || "..".equals(leaf)) return "";
        StringBuilder safe = new StringBuilder(leaf.length());
        boolean lastSpace = false;
        for (int i = 0; i < leaf.length(); ) {
            int cp = leaf.codePointAt(i);
            i += Character.charCount(cp);
            if (cp == '<' || cp == '>' || cp == ':' || cp == '"' || cp == '/' || cp == '\\'
                || cp == '|' || cp == '?' || cp == '*') {
                safe.append('_');
                lastSpace = false;
            } else if (Character.isWhitespace(cp)) {
                if (!lastSpace) {
                    safe.append(' ');
                    lastSpace = true;
                }
            } else {
                safe.appendCodePoint(cp);
                lastSpace = false;
            }
        }
        String result = stripEdgeDotsAndSpaces(safe.toString());
        if (result.isEmpty() || ".".equals(result) || "..".equals(result)) return "";
        return result;
    }

    private static String stripEdgeDotsAndSpaces(String s) {
        int start = 0;
        int end = s.length();
        while (start < end && (s.charAt(start) == '.' || Character.isWhitespace(s.charAt(start)))) start++;
        while (end > start && (s.charAt(end - 1) == '.' || Character.isWhitespace(s.charAt(end - 1)))) end--;
        return s.substring(start, end);
    }

    static String extractValidExtension(String filename) {
        if (filename == null) return null;
        int dot = filename.lastIndexOf('.');
        if (dot <= 0 || dot >= filename.length() - 1) return null;
        String ext = filename.substring(dot + 1);
        return SAFE_EXT.matcher(ext).matches() ? ext : null;
    }

    /**
     * Fast O(1) preflight length/header check suitable for the UI thread before
     * offloading full data: URL decoding to a background executor.
     */
    static DataUrlPreflight preflightDataUrl(String url, int maxBytes) {
        if (url == null || !url.regionMatches(true, 0, "data:", 0, 5)) {
            throw new IllegalArgumentException("Format tautan data: tidak valid.");
        }
        int searchEnd = Math.min(url.length(), 5 + MAX_DATA_URL_HEADER_CHARS);
        int comma = -1;
        for (int i = 5; i < searchEnd; i++) {
            if (url.charAt(i) == ',') {
                comma = i;
                break;
            }
        }
        if (comma < 0) {
            throw new IllegalArgumentException("Header tautan data: tidak valid atau terlalu panjang.");
        }
        int payloadLen = url.length() - (comma + 1);
        if (payloadLen <= 0) {
            throw new IllegalArgumentException("Berkas data: kosong.");
        }
        String meta = url.substring(5, comma).trim();
        boolean isBase64 = false;
        String mime = "text/plain";
        if (!meta.isEmpty()) {
            String[] parts = meta.split(";");
            if (parts.length > 0 && !parts[0].trim().isEmpty()) {
                String candidate = cleanMimeType(parts[0]);
                if (!candidate.isEmpty()) mime = candidate;
            }
            if (parts.length > 0 && "base64".equalsIgnoreCase(parts[parts.length - 1].trim())) {
                isBase64 = true;
            }
        }
        long maxRawLen = isBase64 ? ((long) maxBytes * 2L) + 64L : ((long) maxBytes * 3L) + 64L;
        if (payloadLen > maxRawLen) {
            throw new IllegalArgumentException("Ukuran berkas melebihi batas.");
        }
        return new DataUrlPreflight(mime, isBase64, comma + 1);
    }

    static DataUrl parseDataUrl(String url, int maxBytes) {
        DataUrlPreflight pre = preflightDataUrl(url, maxBytes);
        String payload = url.substring(pre.payloadStart);
        byte[] decoded;
        if (pre.base64) {
            StringBuilder compact = new StringBuilder(Math.min(payload.length(), 1024));
            long maxChars = ((long) maxBytes * 4L) / 3L + 8L;
            for (int i = 0; i < payload.length(); i++) {
                char c = payload.charAt(i);
                if (c == ' ' || c == '\t' || c == '\r' || c == '\n') continue;
                if (compact.length() >= maxChars) {
                    throw new IllegalArgumentException("Ukuran berkas melebihi batas.");
                }
                compact.append(c);
            }
            if (compact.length() == 0) {
                throw new IllegalArgumentException("Berkas data: kosong.");
            }
            try {
                decoded = Base64.getDecoder().decode(compact.toString());
            } catch (IllegalArgumentException ex) {
                throw new IllegalArgumentException("Isi base64 pada tautan data: tidak valid.");
            }
        } else {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            for (int i = 0; i < payload.length(); i++) {
                char c = payload.charAt(i);
                if (c == '%' && i + 2 < payload.length()) {
                    int hi = hexDigit(payload.charAt(i + 1));
                    int lo = hexDigit(payload.charAt(i + 2));
                    if (hi >= 0 && lo >= 0) {
                        out.write((hi << 4) | lo);
                        i += 2;
                    } else {
                        out.write((byte) c);
                    }
                } else {
                    byte[] utf8 = String.valueOf(c).getBytes(StandardCharsets.UTF_8);
                    out.write(utf8, 0, utf8.length);
                }
                if (out.size() > maxBytes) {
                    throw new IllegalArgumentException("Ukuran berkas melebihi batas.");
                }
            }
            decoded = out.toByteArray();
        }
        if (decoded.length == 0) {
            throw new IllegalArgumentException("Berkas data: kosong.");
        }
        if (decoded.length > maxBytes) {
            throw new IllegalArgumentException("Ukuran berkas melebihi batas.");
        }
        return new DataUrl(pre.mimeType, decoded);
    }
}
