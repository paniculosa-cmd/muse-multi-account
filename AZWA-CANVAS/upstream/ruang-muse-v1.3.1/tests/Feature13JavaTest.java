package id.ruangmuse.hub;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

public final class Feature13JavaTest {
    private static void expect(Object expected, Object actual, String label) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(label + ": expected " + expected + ", got " + actual);
        }
    }

    private static void expectThrows(Class<? extends Throwable> type, Runnable fn, String label) {
        try {
            fn.run();
        } catch (Throwable ex) {
            if (type.isInstance(ex)) return;
            throw new AssertionError(label + ": expected " + type.getSimpleName() + ", got " + ex);
        }
        throw new AssertionError(label + ": expected exception " + type.getSimpleName() + " was not thrown");
    }

    private static final class RuntimeExceptionWrapper extends RuntimeException {
        final Throwable cause;
        RuntimeExceptionWrapper(Throwable cause) { super(cause); this.cause = cause; }
    }

    private static void expectThrowsWrapped(Class<? extends Throwable> type, Runnable fn, String label) {
        try {
            fn.run();
        } catch (RuntimeExceptionWrapper w) {
            if (type.isInstance(w.cause)) return;
            throw new AssertionError(label + ": expected " + type.getSimpleName() + ", got " + w.cause);
        } catch (Throwable ex) {
            if (type.isInstance(ex)) return;
            throw new AssertionError(label + ": expected " + type.getSimpleName() + ", got " + ex);
        }
        throw new AssertionError(label + ": expected exception " + type.getSimpleName());
    }

    // Minimal in-memory BackupJson.Obj / Arr with read counters to prove cap-before-loop (Finding #13).
    private static final class MapObj implements BackupJson.Obj {
        private final Map<String, Object> map;
        final AtomicInteger optCalls = new AtomicInteger(0);

        MapObj(Map<String, Object> map) { this.map = map; }
        @Override public int length() { return map.size(); }
        @Override public boolean has(String key) { return map.containsKey(key); }
        @Override public boolean isNull(String key) { return map.get(key) == null; }
        @Override public Object opt(String key) {
            optCalls.incrementAndGet();
            return map.get(key);
        }
        @Override public Iterable<String> keys() { return map.keySet(); }
    }

    private static final class ListArr implements BackupJson.Arr {
        private final List<Object> list;
        final AtomicInteger optCalls = new AtomicInteger(0);

        ListArr(List<Object> list) { this.list = list; }
        @Override public int length() { return list.size(); }
        @Override public Object opt(int index) {
            optCalls.incrementAndGet();
            return list.get(index);
        }
    }

    private static MapObj mapObj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put((String) kv[i], kv[i + 1]);
        }
        return new MapObj(m);
    }

    private static ListArr listArr(Object... items) {
        return new ListArr(Arrays.asList(items));
    }

    private static void testVersionCompareAndUpdateGuards() throws Exception {
        expect(0, VersionCompare.compare("1.3", "1.3.0"), "1.3 == 1.3.0");
        expect(0, VersionCompare.compare("v1.3", "V1.3.0"), "v1.3 == V1.3.0");
        expect(0, VersionCompare.compare("1.3.0+build.42", "1.3"), "build metadata ignored");
        expect(true, VersionCompare.isNewer("1.3", "1.2.1"), "1.3 > 1.2.1");
        expect(true, VersionCompare.isNewer("v1.3.1", "1.3"), "v1.3.1 > 1.3");
        expect(0, VersionCompare.compare("1.3.1", "v1.3.1"), "1.3.1 == v1.3.1");
        expect(false, VersionCompare.isNewer("1.3", "1.3.1"), "1.3 not newer than 1.3.1");
        expect(50, BackupPolicy.MAX_ACCOUNTS, "account cap aligned at 50");
        expect(true, VersionCompare.isNewer("v1.10.0", "1.9.9"), "1.10.0 > 1.9.9");
        expect(true, VersionCompare.isNewer("2.0", "1.99.99"), "2.0 > 1.99.99");
        expect(false, VersionCompare.isNewer("1.2.1", "1.3"), "1.2.1 not newer than 1.3");
        expect(false, VersionCompare.isNewer("v1.3.0", "1.3"), "v1.3.0 not newer than 1.3");

        // SemVer prerelease ordering
        expect(true, VersionCompare.isNewer("1.4.0", "1.4.0-rc.1"), "final > rc");
        expect(true, VersionCompare.isNewer("1.4.0-rc.1", "1.4.0-beta.10"), "rc > beta");
        expect(true, VersionCompare.isNewer("1.4.0-beta.10", "1.4.0-beta.2"), "beta.10 > beta.2");
        expect(true, VersionCompare.isNewer("1.4.0-alpha.1", "1.4.0-alpha"), "alpha.1 > alpha");
        expect(false, VersionCompare.isNewer("1.3.0-beta.1", "1.3"), "prerelease not newer than final");

        // Invalid versions rejected
        for (String bad : new String[]{null, "", "   ", "v", "abc", "1..3", ".1.3", "1.3.", "1.3-", "1.3+", "1.2.3.4.5.6", "1000000000.0", "1.3 beta"}) {
            expect(null, VersionCompare.parse(bad), "invalid version rejected: " + bad);
        }
        expectThrows(IllegalArgumentException.class, () -> VersionCompare.compare("bad", "1.3"), "compare rejects invalid");

        // Finding #9: Strict GitHub release URL allowlist (reject %2e, %2f, %5c, .., query, fragment, download)
        expect(true, VersionCompare.isSafeReleaseUrl("https://github.com/yonschpnks/ruang-muse/releases"), "releases root ok");
        expect(true, VersionCompare.isSafeReleaseUrl("https://github.com/yonschpnks/ruang-muse/releases/latest"), "releases latest ok");
        expect(true, VersionCompare.isSafeReleaseUrl("https://github.com/yonschpnks/ruang-muse/releases/tag/v1.4.0"), "releases tag ok");
        expect(true, VersionCompare.isSafeReleaseUrl("https://github.com/yonschpnks/ruang-muse/releases/tag/v1.4.0-rc.1+build.2"), "releases tag semver ok");

        for (String badUrl : new String[]{
            "http://github.com/yonschpnks/ruang-muse/releases/latest",
            "https://evil.example/yonschpnks/ruang-muse/releases/latest",
            "https://github.com/other/ruang-muse/releases/latest",
            "https://github.com/yonschpnks/ruang-muse/releases/../evil",
            "https://github.com/yonschpnks/ruang-muse/releases/%2e%2e/issues",
            "https://github.com/yonschpnks/ruang-muse/releases/%2E%2E%2Fissues",
            "https://github.com/yonschpnks/ruang-muse/releases/..%2fevil",
            "https://github.com/yonschpnks/ruang-muse/releases/tag/v1.3%2f..%2f..%2fevil",
            "https://github.com/yonschpnks/ruang-muse/releases/tag/v1.3%5c..%5cevil",
            "https://github.com/yonschpnks/ruang-muse/releases/tag/..%2fsecret",
            "https://github.com/yonschpnks/ruang-muse/releases/tag/v1..3",
            "https://github.com/yonschpnks/ruang-muse/releases/tag/..",
            "https://github.com/yonschpnks/ruang-muse/releases/tag/v1.3?redirect=evil",
            "https://github.com/yonschpnks/ruang-muse/releases/tag/v1.3#frag",
            "https://github.com/yonschpnks/ruang-muse/releases/download/v1.3/app.apk",
            "https://user@github.com/yonschpnks/ruang-muse/releases/latest"
        }) {
            expect(false, VersionCompare.isSafeReleaseUrl(badUrl), "unsafe release URL rejected: " + badUrl);
        }
        expect(VersionCompare.RELEASES_LATEST_URL, VersionCompare.safeReleaseUrlOrFallback("https://github.com/yonschpnks/ruang-muse/releases/%2e%2e/evil"), "encoded bypass falls back");

        // Finding #10: Slow-drip deadline enforcement on bounded stream reader
        AtomicLong fakeClock = new AtomicLong(0L);
        InputStream slowDrip = new InputStream() {
            int count = 0;
            @Override public int read() {
                // Each read advances clock by 6 seconds; deadline is 20 seconds -> must time out on 4th read.
                fakeClock.addAndGet(6_000_000_000L);
                return count++ < 100 ? 'a' : -1;
            }
            @Override public int read(byte[] b, int off, int len) {
                int v = read();
                if (v == -1) return -1;
                b[off] = (byte) v;
                return 1;
            }
        };
        expectThrowsWrapped(SocketTimeoutException.class, () -> {
            try {
                VersionCompare.readStreamBoundedWithDeadline(
                    slowDrip, 1024, 20_000_000_000L, fakeClock::get
                );
            } catch (IOException e) {
                throw new RuntimeExceptionWrapper(e);
            }
        }, "slow-drip stream hits absolute deadline");

        // Fast stream within deadline succeeds
        AtomicLong fastClock = new AtomicLong(0L);
        String body = VersionCompare.readStreamBoundedWithDeadline(
            new ByteArrayInputStream("{\"tag_name\":\"v1.4.0\"}".getBytes(StandardCharsets.UTF_8)),
            1024, 20_000_000_000L, fastClock::get
        );
        expect("{\"tag_name\":\"v1.4.0\"}", body, "fast stream read succeeds");

        // Finding #11: Native update check cooldown
        VersionCompare.UpdateCooldown cd = new VersionCompare.UpdateCooldown(15_000L);
        expect(0L, cd.tryBegin(1_000L), "first update check allowed");
        expect(10_000L, cd.tryBegin(6_000L), "second update check blocked with 10s remaining");
        expect(0L, cd.tryBegin(16_000L), "update check allowed after cooldown expires");

        System.out.println("PASS: VersionCompare, strict release URL allowlist (#9), slow-drip deadline (#10), and cooldown (#11)");
    }

    private static void testDownloadPolicy() {
        // Scheme classification
        expect(DownloadPolicy.SchemeKind.HTTPS, DownloadPolicy.classifyScheme("https://muse.ai/files/report.pdf"), "https");
        expect(DownloadPolicy.SchemeKind.HTTP, DownloadPolicy.classifyScheme("http://files.example.com/a.zip"), "http");
        expect(DownloadPolicy.SchemeKind.BLOB, DownloadPolicy.classifyScheme("blob:https://muse.ai/550e8400-e29b-41d4-a716-446655440000"), "blob");
        expect(DownloadPolicy.SchemeKind.DATA, DownloadPolicy.classifyScheme("data:text/plain;base64,SGVsbG8="), "data");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("javascript:alert(1)"), "javascript rejected");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("file:///etc/passwd"), "file rejected");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("intent://scan"), "intent rejected");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("content://media/1"), "content rejected");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("ftp://example.com/a.zip"), "ftp rejected");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("https://user:pass@muse.ai/a.pdf"), "userinfo rejected");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("blob:javascript:alert(1)"), "blob javascript rejected");
        expect(DownloadPolicy.SchemeKind.UNSUPPORTED, DownloadPolicy.classifyScheme("data:text/plain"), "data without comma rejected");

        // Finding #2: Cookie & redirect policy (Cookie ONLY on exact same-origin HTTPS; never over HTTP;
        // cross-host strips Cookie permanently; HTTPS->HTTP downgrade rejected)
        expect(true, DownloadPolicy.shouldSendCookie("https://muse.ai/dl/1", "https://muse.ai/dl/2", true), "same-origin https sends cookie");
        expect(true, DownloadPolicy.shouldSendCookie("https://muse.ai/dl/1", "https://MUSE.AI:443/dl/2", true), "normalized port/case sends cookie");
        expect(false, DownloadPolicy.shouldSendCookie("http://muse.ai/dl/1", "http://muse.ai/dl/1", true), "plaintext http NEVER sends cookie");
        expect(false, DownloadPolicy.shouldSendCookie("https://muse.ai/dl/1", "https://cdn.muse.ai/dl/2", true), "cross-host never sends cookie");
        expect(false, DownloadPolicy.shouldSendCookie("https://muse.ai/dl/1", "https://muse.ai:8443/dl/2", true), "different port never sends cookie");
        expect(false, DownloadPolicy.shouldSendCookie("https://muse.ai/dl/1", "https://muse.ai/dl/2", false), "stripped cookie stays stripped on bounce-back");

        DownloadPolicy.RedirectDecision sameOrigin = DownloadPolicy.evaluateRedirect(
            "https://muse.ai/dl/1", "https://muse.ai/dl/1", "/dl/final.pdf", true
        );
        expect(DownloadPolicy.RedirectAction.FOLLOW_WITH_COOKIE, sameOrigin.action, "same-origin relative redirect keeps cookie");
        expect("https://muse.ai/dl/final.pdf", sameOrigin.resolvedUrl, "relative redirect resolved");

        DownloadPolicy.RedirectDecision crossHost = DownloadPolicy.evaluateRedirect(
            "https://muse.ai/dl/1", "https://muse.ai/dl/1", "https://cdn.muse.ai/signed/file.pdf", true
        );
        expect(DownloadPolicy.RedirectAction.FOLLOW_STRIP_COOKIE, crossHost.action, "cross-host https redirect strips cookie");
        expect("https://cdn.muse.ai/signed/file.pdf", crossHost.resolvedUrl, "cross-host resolved url");

        DownloadPolicy.RedirectDecision bounceBack = DownloadPolicy.evaluateRedirect(
            "https://muse.ai/dl/1", "https://cdn.muse.ai/signed/file.pdf", "https://muse.ai/dl/2", false
        );
        expect(DownloadPolicy.RedirectAction.FOLLOW_STRIP_COOKIE, bounceBack.action, "bounce-back stays stripped after cross-host");

        DownloadPolicy.RedirectDecision downgrade = DownloadPolicy.evaluateRedirect(
            "https://muse.ai/dl/1", "https://muse.ai/dl/1", "http://muse.ai/dl/1", true
        );
        expect(DownloadPolicy.RedirectAction.REJECT_DOWNGRADE, downgrade.action, "https->http downgrade rejected");

        DownloadPolicy.RedirectDecision crossDowngrade = DownloadPolicy.evaluateRedirect(
            "https://muse.ai/dl/1", "https://cdn.muse.ai/dl/1", "http://cdn.muse.ai/dl/1", false
        );
        expect(DownloadPolicy.RedirectAction.REJECT_DOWNGRADE, crossDowngrade.action, "cross-host https->http downgrade rejected");

        DownloadPolicy.RedirectDecision unsafeScheme = DownloadPolicy.evaluateRedirect(
            "https://muse.ai/dl/1", "https://muse.ai/dl/1", "file:///etc/passwd", true
        );
        expect(DownloadPolicy.RedirectAction.REJECT_UNSAFE, unsafeScheme.action, "file: redirect rejected");

        DownloadPolicy.RedirectDecision userinfoRedir = DownloadPolicy.evaluateRedirect(
            "https://muse.ai/dl/1", "https://muse.ai/dl/1", "https://user:pass@muse.ai/dl/2", true
        );
        expect(DownloadPolicy.RedirectAction.REJECT_UNSAFE, userinfoRedir.action, "userinfo redirect rejected");

        // Finding #3: Per-session download dialog rate limiter & cancel cooldown
        DownloadPolicy.DialogRateLimiter limiter = new DownloadPolicy.DialogRateLimiter();
        long t = 10_000L;
        for (int i = 0; i < DownloadPolicy.MAX_DIALOGS_PER_MINUTE; i++) {
            expect(DownloadPolicy.DialogRateLimiter.Status.ALLOWED, limiter.tryAcquire("s1", t + i * 1000L).status, "dialog " + i + " allowed");
        }
        expect(DownloadPolicy.DialogRateLimiter.Status.RATE_LIMITED, limiter.tryAcquire("s1", t + 10_000L).status, "6th dialog in 1 min blocked");
        expect(DownloadPolicy.DialogRateLimiter.Status.ALLOWED, limiter.tryAcquire("s2", t + 10_000L).status, "other session unaffected");
        expect(DownloadPolicy.DialogRateLimiter.Status.ALLOWED, limiter.tryAcquire("s1", t + 61_000L).status, "allowed after window expires");

        limiter.recordCancel("s2", t + 20_000L);
        expect(DownloadPolicy.DialogRateLimiter.Status.COOLDOWN, limiter.tryAcquire("s2", t + 25_000L).status, "cooldown blocks after cancel");
        expect(DownloadPolicy.DialogRateLimiter.Status.ALLOWED, limiter.tryAcquire("s2", t + 50_000L).status, "allowed after 30s cancel cooldown");
        limiter.clearSession("s1");
        expect(DownloadPolicy.DialogRateLimiter.Status.ALLOWED, limiter.tryAcquire("s1", t + 10_000L).status, "cleared session reset");

        // Blob origin check
        expect(true, DownloadPolicy.isSafeBlobForPage("blob:https://muse.ai/123", "https://muse.ai/chat/1"), "same-origin blob");
        expect(true, DownloadPolicy.isSafeBlobForPage("blob:https://muse.ai:443/123", "https://muse.ai/chat/1"), "default port blob");
        expect(false, DownloadPolicy.isSafeBlobForPage("blob:https://evil.example/123", "https://muse.ai/chat/1"), "cross-origin blob rejected");

        // Content-Disposition parsing
        expect("laporan akhir.pdf",
            DownloadPolicy.parseContentDispositionFilename("attachment; filename=\"fallback.pdf\"; filename*=UTF-8''laporan%20akhir.pdf"),
            "filename* preferred over filename");
        expect("ringkasan.docx",
            DownloadPolicy.parseContentDispositionFilename("attachment; filename=\"ringkasan.docx\""),
            "quoted filename");
        expect("data.csv",
            DownloadPolicy.parseContentDispositionFilename("attachment; filename=data.csv; size=123"),
            "unquoted filename");

        // Path traversal & filename sanitization
        expect("passwd", DownloadPolicy.sanitizeFilename("../../etc/passwd", ""), "unix path traversal stripped");
        expect("passwd.txt", DownloadPolicy.sanitizeFilename("../../etc/passwd", "text/plain"), "traversal stripped + mime ext");
        expect("evil.exe", DownloadPolicy.sanitizeFilename("..\\..\\windows\\evil.exe", ""), "windows path traversal stripped");
        expect("unduhan.pdf", DownloadPolicy.sanitizeFilename("foo/bar/..", "application/pdf"), "trailing dotdot falls back");
        expect("unduhan.png", DownloadPolicy.sanitizeFilename("...", "image/png"), "dots only falls back");
        expect("hidden.txt", DownloadPolicy.sanitizeFilename("...hidden.txt", ""), "leading dots removed");
        expect("invoicegnp.exe", DownloadPolicy.sanitizeFilename("invoice\u202egnp.exe", ""), "RLO bidi char removed");
        expect("abc_def.txt", DownloadPolicy.sanitizeFilename("abc:def\r\n\0.txt", ""), "control & colon sanitized");
        expect("unduhan_CON.txt", DownloadPolicy.sanitizeFilename("CON.txt", ""), "reserved CON prefixed");
        expect("unduhan_nul.pdf", DownloadPolicy.sanitizeFilename("nul", "application/pdf"), "reserved nul prefixed + ext");

        // Finding #8: UTF-8 byte cap <= 200 without splitting surrogate pairs + executable/.apk detection
        String longName = DownloadPolicy.sanitizeFilename("a".repeat(250) + ".pdf", "");
        expect(true, longName.length() <= DownloadPolicy.MAX_FILENAME_LENGTH, "long ASCII name capped");
        expect(true, DownloadPolicy.utf8ByteLength(longName) <= DownloadPolicy.MAX_FILENAME_UTF8_BYTES, "long ASCII <= 200 UTF-8 bytes");
        expect(true, longName.endsWith(".pdf"), "long name preserves .pdf");

        String emojiName = DownloadPolicy.sanitizeFilename("\uD83D\uDE00".repeat(80) + ".pdf", "");
        expect(true, DownloadPolicy.utf8ByteLength(emojiName) <= DownloadPolicy.MAX_FILENAME_UTF8_BYTES, "emoji name <= 200 UTF-8 bytes");
        expect(true, emojiName.endsWith(".pdf"), "emoji name preserves .pdf");
        // Verify zero unmatched surrogates
        for (int i = 0; i < emojiName.length(); i++) {
            char c = emojiName.charAt(i);
            if (Character.isHighSurrogate(c)) {
                expect(true, i + 1 < emojiName.length() && Character.isLowSurrogate(emojiName.charAt(i + 1)), "high surrogate paired");
                i++;
            } else {
                expect(false, Character.isLowSurrogate(c), "no lone low surrogate");
            }
        }

        String cjkName = DownloadPolicy.sanitizeFilename("\u6587".repeat(100) + ".txt", "");
        expect(true, DownloadPolicy.utf8ByteLength(cjkName) <= DownloadPolicy.MAX_FILENAME_UTF8_BYTES, "CJK 3-byte name <= 200 UTF-8 bytes");
        expect(true, cjkName.endsWith(".txt"), "CJK name preserves .txt");

        expect(true, DownloadPolicy.isDangerousExecutableExtension("update.apk"), ".apk flagged executable");
        expect(true, DownloadPolicy.isDangerousExecutableExtension("APP.APK"), ".APK flagged executable");
        expect(true, DownloadPolicy.isDangerousExecutableExtension("setup.exe"), ".exe flagged executable");
        expect(true, DownloadPolicy.isDangerousExecutableExtension("run.sh"), ".sh flagged executable");
        expect(true, DownloadPolicy.isDangerousExecutableExtension("tool.dex"), ".dex flagged executable");
        expect(false, DownloadPolicy.isDangerousExecutableExtension("laporan.pdf"), ".pdf not executable");
        expect(false, DownloadPolicy.isDangerousExecutableExtension("foto.png"), ".png not executable");
        expect(false, DownloadPolicy.isDangerousExecutableExtension("tanpaekstensi"), "no-ext not executable");

        // URL filename resolution
        expect("hasil gambar.png",
            DownloadPolicy.resolveFilename("https://muse.ai/files/hasil%20gambar.png?sig=abc#frag", null, "image/png"),
            "url filename decoded without query");
        expect("unduhan.zip",
            DownloadPolicy.resolveFilename("blob:https://muse.ai/uuid-1", null, "application/zip"),
            "blob fallback filename + mime ext");

        // Finding #4: Fast data: URL preflight + full parsing & size limit
        DownloadPolicy.DataUrlPreflight pre = DownloadPolicy.preflightDataUrl("data:text/plain;base64,SGVsbG8=", 1024);
        expect("text/plain", pre.mimeType, "preflight mime");
        expect(true, pre.base64, "preflight base64");
        expectThrows(IllegalArgumentException.class,
            () -> DownloadPolicy.preflightDataUrl("data:text/plain;base64," + "A".repeat(3000), 100),
            "preflight rejects oversized base64 in O(1)");
        expectThrows(IllegalArgumentException.class,
            () -> DownloadPolicy.preflightDataUrl("data:" + "x".repeat(300) + ",abc", 1024),
            "preflight rejects oversized header");

        DownloadPolicy.DataUrl dataB64 = DownloadPolicy.parseDataUrl("data:text/plain;charset=utf-8;base64,SGVsbG8=", 1024);
        expect("text/plain", dataB64.mimeType, "data base64 mime");
        expect("Hello", new String(dataB64.bytes, StandardCharsets.UTF_8), "data base64 content");

        DownloadPolicy.DataUrl dataPlain = DownloadPolicy.parseDataUrl("data:text/csv,a%2Cb%0A1%2C2", 1024);
        expect("text/csv", dataPlain.mimeType, "data urlencoded mime");
        expect("a,b\n1,2", new String(dataPlain.bytes, StandardCharsets.UTF_8), "data urlencoded content");

        String bigB64 = Base64.getEncoder().encodeToString(new byte[200]);
        expectThrows(IllegalArgumentException.class,
            () -> DownloadPolicy.parseDataUrl("data:application/octet-stream;base64," + bigB64, 100),
            "data URL exceeding size limit rejected");
        expectThrows(IllegalArgumentException.class,
            () -> DownloadPolicy.parseDataUrl("data:text/plain;base64,!!!not-base64!!!", 1024),
            "invalid base64 data URL rejected");
        expectThrows(IllegalArgumentException.class,
            () -> DownloadPolicy.parseDataUrl("data:text/plain;base64,", 1024),
            "empty data URL rejected");

        System.out.println("PASS: DownloadPolicy redirect/cookie (#2), rate limiter (#3), preflight (#4), UTF-8 & executable (#8)");
    }

    private static void testBackupExportStagingAndStreamClose() throws Exception {
        // Finding #1 (CRITICAL): Export bytes written MUST equal original payload (never NUL-filled via aliasing)
        byte[] originalPayload = "{\"format\":\"ruang-muse-backup\",\"version\":1,\"encrypted\":false}".getBytes(StandardCharsets.UTF_8);
        byte[] stagingCopy = Arrays.copyOf(originalPayload, originalPayload.length);

        BackupExportStaging staging = new BackupExportStaging();
        staging.stage(stagingCopy, false, "");

        BackupExportStaging.Staged taken = staging.take();
        // Calling clear() after take() must NOT zero the taken buffer!
        staging.clear();
        expect(true, Arrays.equals(originalPayload, taken.bytes), "taken buffer unaffected by clear()");

        AtomicBoolean closedBeforeReturn = new AtomicBoolean(false);
        ByteArrayOutputStream written = new ByteArrayOutputStream() {
            @Override public void close() throws IOException {
                super.close();
                closedBeforeReturn.set(true);
            }
        };

        BackupExportStaging.writeCloseAndWipe(() -> written, taken.bytes);

        // Finding #19: Stream MUST be closed before writeCloseAndWipe returns
        expect(true, closedBeforeReturn.get(), "output stream closed before success return");
        // Finding #1: Exact byte equality with original payload (NOT all NUL bytes!)
        byte[] exported = written.toByteArray();
        expect(originalPayload.length, exported.length, "exported byte length matches payload");
        expect(true, Arrays.equals(originalPayload, exported), "exported bytes == original payload (not NUL)");
        // Source buffer must be wiped to zero AFTER writing
        for (byte b : taken.bytes) {
            expect((byte) 0, b, "source buffer wiped after write");
        }

        // Finding #19: If close() throws IOException, writeCloseAndWipe MUST throw (no premature success)
        byte[] failBuf = "payload-for-close-error".getBytes(StandardCharsets.UTF_8);
        OutputStream failingOnClose = new OutputStream() {
            @Override public void write(int b) {}
            @Override public void close() throws IOException {
                throw new IOException("Simulated disk full on close()");
            }
        };
        expectThrowsWrapped(IOException.class, () -> {
            try {
                BackupExportStaging.writeCloseAndWipe(() -> failingOnClose, failBuf);
            } catch (IOException e) {
                throw new RuntimeExceptionWrapper(e);
            }
        }, "close() failure propagates instead of reporting premature success");
        for (byte b : failBuf) {
            expect((byte) 0, b, "buffer wiped even when close() fails");
        }

        // Cancelled staging without take() wipes buffer
        byte[] cancelBuf = "secret-backup-data".getBytes(StandardCharsets.UTF_8);
        staging.stage(cancelBuf, true, "");
        staging.clear();
        for (byte b : cancelBuf) {
            expect((byte) 0, b, "cancelled staging wiped");
        }

        System.out.println("PASS: BackupExportStaging non-NUL export (#1) and post-close success (#19)");
    }

    private static BackupPolicy.BackupPayload validSamplePayload(String photo, Map<String, byte[]> avatars) {
        Map<String, Boolean> rules = new LinkedHashMap<>();
        rules.put("weather", true);
        rules.put("time", false);
        BackupPolicy.SettingsData settings = new BackupPolicy.SettingsData(
            "Yons", true, "grid", 4, true, false, rules
        );
        List<BackupPolicy.AccountData> accounts = List.of(
            new BackupPolicy.AccountData(1, "Personal", "yons@example.com", 2, photo),
            new BackupPolicy.AccountData(2, "Studio", "", 3, "")
        );
        List<BackupPolicy.SkillData> skills = List.of(
            new BackupPolicy.SkillData("Riset", "Instruksi riset", 1, List.of(2), 1)
        );
        return new BackupPolicy.BackupPayload(settings, accounts, List.of(1, 2), skills, avatars);
    }

    private static byte[] sampleWebpBytes() {
        return new byte[]{'R', 'I', 'F', 'F', 16, 0, 0, 0, 'W', 'E', 'B', 'P', 'V', 'P', '8', ' '};
    }

    private static void expectValidationFails(BackupPolicy.BackupPayload payload, String label) {
        try {
            BackupPolicy.validate(payload);
        } catch (BackupPolicy.ValidationException expected) {
            return;
        }
        throw new AssertionError(label + ": expected ValidationException");
    }

    private static void testBackupJsonStrictAndCapBeforeParse() throws Exception {
        // Finding #20: Strict envelope header types (reject string/float coercion)
        MapObj validPlainData = mapObj(
            "settings", mapObj("name", "Yons", "dark", false, "view", "grid", "panels", 2, "notifyDone", false, "snippets", false),
            "accounts", listArr(mapObj("id", 1, "name", "Akun 1", "email", "a@example.com", "pic", 1, "photo", ""))
        );
        BackupJson.ParsedEnvelope okPlain = BackupJson.parseEnvelope(mapObj(
            "format", BackupPolicy.FORMAT,
            "version", 1,
            "encrypted", false,
            "data", validPlainData
        ));
        expect(false, okPlain.encrypted, "valid plain envelope parsed");

        // Coerced version "1" or 1.0 rejected
        for (Object badVer : new Object[]{"1", 1.0, 1.5, true, null}) {
            expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
                try {
                    BackupJson.parseEnvelope(mapObj(
                        "format", BackupPolicy.FORMAT, "version", badVer, "encrypted", false, "data", validPlainData
                    ));
                } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
            }, "reject non-int version: " + badVer);
        }

        // Coerced encrypted "true" / "false" / missing rejected
        for (Object badEnc : new Object[]{"true", "false", 1, null}) {
            expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
                try {
                    BackupJson.parseEnvelope(mapObj(
                        "format", BackupPolicy.FORMAT, "version", 1, "encrypted", badEnc, "data", validPlainData
                    ));
                } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
            }, "reject non-boolean encrypted: " + badEnc);
        }

        // Valid encrypted envelope metadata + strict iteration type + Finding #22 pre-password crypto validation
        String goodSalt = Base64.getEncoder().encodeToString(new byte[16]);
        String goodIv = Base64.getEncoder().encodeToString(new byte[12]);
        String goodCt = Base64.getEncoder().encodeToString(new byte[32]);

        BackupJson.ParsedEnvelope okEnc = BackupJson.parseEnvelope(mapObj(
            "format", BackupPolicy.FORMAT,
            "version", 1,
            "encrypted", true,
            "kdf", mapObj("name", BackupCrypto.KDF_NAME, "iterations", 210_000, "keyLength", 256, "salt", goodSalt),
            "cipher", mapObj("name", BackupCrypto.CIPHER_NAME, "iv", goodIv, "tagLength", 128),
            "ciphertext", goodCt
        ));
        expect(true, okEnc.encrypted, "valid encrypted envelope (210k) parsed");

        // Coerced iterations "210000" or 210000.5 rejected (#20)
        for (Object badIter : new Object[]{"210000", 210000.0, 210000.5}) {
            expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
                try {
                    BackupJson.parseEnvelope(mapObj(
                        "format", BackupPolicy.FORMAT, "version", 1, "encrypted", true,
                        "kdf", mapObj("name", BackupCrypto.KDF_NAME, "iterations", badIter, "keyLength", 256, "salt", goodSalt),
                        "cipher", mapObj("name", BackupCrypto.CIPHER_NAME, "iv", goodIv, "tagLength", 128),
                        "ciphertext", goodCt
                    ));
                } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
            }, "reject coerced iterations: " + badIter);
        }

        // Finding #22: Malformed base64 or wrong length salt/IV/ciphertext rejected BEFORE password prompt
        String shortSalt = Base64.getEncoder().encodeToString(new byte[8]);
        String shortIv = Base64.getEncoder().encodeToString(new byte[8]);
        String shortCt = Base64.getEncoder().encodeToString(new byte[12]);
        Object[][] badCryptoCases = new Object[][]{
            {"bad salt b64", "!!!bad!!!", goodIv, goodCt},
            {"short salt", shortSalt, goodIv, goodCt},
            {"bad iv b64", goodSalt, "!!!bad!!!", goodCt},
            {"short iv", goodSalt, shortIv, goodCt},
            {"bad ct b64", goodSalt, goodIv, "!!!bad!!!"},
            {"short ct", goodSalt, goodIv, shortCt}
        };
        for (Object[] c : badCryptoCases) {
            expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
                try {
                    BackupJson.parseEnvelope(mapObj(
                        "format", BackupPolicy.FORMAT, "version", 1, "encrypted", true,
                        "kdf", mapObj("name", BackupCrypto.KDF_NAME, "iterations", 210_000, "keyLength", 256, "salt", c[1]),
                        "cipher", mapObj("name", BackupCrypto.CIPHER_NAME, "iv", c[2], "tagLength", 128),
                        "ciphertext", c[3]
                    ));
                } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
            }, "pre-password crypto validation rejects " + c[0]);
        }

        // Finding #13: Cap checks BEFORE loop / Base64 decode (prove 0 reads / 0 decodes!)
        MapObj validSettings = mapObj("name", "Yons", "dark", false, "view", "grid", "panels", 2);

        List<Object> tooManyAccList = new ArrayList<>();
        for (int i = 0; i < 51; i++) tooManyAccList.add(mapObj("id", i + 1, "name", "A" + i, "pic", 1));
        ListArr tooManyAccArr = new ListArr(tooManyAccList);
        expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
            try {
                BackupJson.parsePayload(mapObj("settings", validSettings, "accounts", tooManyAccArr), false, null, Base64.getDecoder()::decode);
            } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
        }, "reject >50 accounts before loop");
        expect(0, tooManyAccArr.optCalls.get(), "0 account elements read when length > 50");

        List<Object> tooManySkillsList = new ArrayList<>();
        for (int i = 0; i < 101; i++) tooManySkillsList.add(mapObj("name", "S" + i, "text", "x"));
        ListArr tooManySkillsArr = new ListArr(tooManySkillsList);
        expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
            try {
                BackupJson.parsePayload(mapObj(
                    "settings", validSettings,
                    "accounts", listArr(mapObj("id", 1, "name", "A", "pic", 1)),
                    "skills", tooManySkillsArr
                ), false, null, Base64.getDecoder()::decode);
            } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
        }, "reject >100 skills before loop");
        expect(0, tooManySkillsArr.optCalls.get(), "0 skill elements read when length > 100");

        ListArr tooManyWatched = listArr(1, 2, 3, 4, 5);
        expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
            try {
                BackupJson.parsePayload(mapObj(
                    "settings", validSettings,
                    "accounts", listArr(mapObj("id", 1, "name", "A", "pic", 1)),
                    "watched", tooManyWatched
                ), false, null, Base64.getDecoder()::decode);
            } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
        }, "reject >4 watched before loop");
        expect(0, tooManyWatched.optCalls.get(), "0 watched elements read when length > 4");

        // >50 avatars rejected BEFORE any base64 decode
        Map<String, Object> tooManyAvatars = new LinkedHashMap<>();
        for (int i = 0; i < 51; i++) {
            tooManyAvatars.put("avatar-12345678-1234-1234-1234-123456789a" + String.format("%02x", i) + ".webp", "AAAA");
        }
        AtomicInteger decodeCalls = new AtomicInteger(0);
        BackupJson.Base64Decoder countingDecoder = s -> {
            decodeCalls.incrementAndGet();
            return Base64.getDecoder().decode(s);
        };
        expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
            try {
                BackupJson.parsePayload(mapObj(
                    "settings", validSettings,
                    "accounts", listArr(mapObj("id", 1, "name", "A", "pic", 1)),
                    "avatars", new MapObj(tooManyAvatars)
                ), false, null, countingDecoder);
            } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
        }, "reject >50 avatars before base64 decode");
        expect(0, decodeCalls.get(), "0 base64 decodes when avatars length > 50");

        // Unreferenced avatar rejected BEFORE base64 decode
        String unrefName = "avatar-12345678-1234-1234-1234-123456789abc.webp";
        expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
            try {
                BackupJson.parsePayload(mapObj(
                    "settings", validSettings,
                    "accounts", listArr(mapObj("id", 1, "name", "A", "pic", 1, "photo", "")),
                    "avatars", mapObj(unrefName, Base64.getEncoder().encodeToString(sampleWebpBytes()))
                ), false, null, countingDecoder);
            } catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
        }, "reject unreferenced avatar before base64 decode");
        expect(0, decodeCalls.get(), "0 base64 decodes for unreferenced avatar");

        // Finding #18: Failed local avatar read counted during export parse
        BackupJson.ParsedPayload exportParsed = BackupJson.parsePayload(mapObj(
            "settings", validSettings,
            "accounts", listArr(mapObj("id", 1, "name", "A", "pic", 1, "photo", unrefName))
        ), true, fname -> null, countingDecoder);
        expect(1, exportParsed.failedLocalAvatars, "missing local avatar counted as failed");
        BackupPolicy.ExportWarnings warnings = new BackupPolicy.ExportWarnings(2, 3, 0, 1, exportParsed.failedLocalAvatars);
        expect(true, warnings.hasAny(), "export warnings detected");
        expect(true, warnings.summaryNote().contains("2 akun") && warnings.summaryNote().contains("3 Skill")
            && warnings.summaryNote().contains("1 avatar lokal gagal"), "export warning summary complete");

        System.out.println("PASS: BackupJson cap-before-parse (#13), export warnings (#18), strict envelope (#20), pre-password crypto (#22)");
    }

    private static void testBackupCryptoAndPolicy() throws Exception {
        // Finding #15: Default iterations = 600,000; old 210k still decryptable; password min 10, reject all-space, max 128
        expect(600_000, BackupCrypto.DEFAULT_ITERATIONS, "default PBKDF2 iterations is 600,000");
        expect(true, BackupCrypto.MIN_ITERATIONS <= 210_000, "MIN_ITERATIONS allows legacy 210k backups");

        byte[] plain = "{\"hello\":\"ruang-muse-1.3\"}".getBytes(StandardCharsets.UTF_8);

        // Legacy 210k round-trip
        BackupCrypto.EncryptedEnvelope legacyEnc = BackupCrypto.encrypt(
            plain, "sandi-lama-kuat".toCharArray(), 210_000
        );
        expect(210_000, legacyEnc.iterations, "legacy 210k iterations preserved");
        byte[] legacyDec = BackupCrypto.decrypt(legacyEnc, "sandi-lama-kuat".toCharArray());
        expect(new String(plain, StandardCharsets.UTF_8), new String(legacyDec, StandardCharsets.UTF_8), "legacy 210k decrypt works");

        // Default 600k round-trip
        BackupCrypto.EncryptedEnvelope defaultEnc = BackupCrypto.encrypt(
            plain, "sandi-baru-600k!".toCharArray()
        );
        expect(600_000, defaultEnc.iterations, "default encrypt uses 600,000 iterations");
        byte[] defaultDec = BackupCrypto.decrypt(defaultEnc, "sandi-baru-600k!".toCharArray());
        expect(new String(plain, StandardCharsets.UTF_8), new String(defaultDec, StandardCharsets.UTF_8), "default 600k round-trip");

        // Password policy enforced in native
        for (String badPwd : new String[]{"", "short9chr", "          ", "\t\t\t\t\t\t\t\t\t\t", "a".repeat(129)}) {
            expectThrows(IllegalArgumentException.class, () -> {
                try { BackupCrypto.encrypt(plain, badPwd.toCharArray(), BackupCrypto.MIN_ITERATIONS); }
                catch (GeneralSecurityException e) { throw new RuntimeException(e); }
            }, "encrypt rejects invalid password len=" + badPwd.length());
        }
        expectThrows(IllegalArgumentException.class, () -> {
            try { BackupCrypto.decrypt(legacyEnc, "a".repeat(129).toCharArray()); }
            catch (GeneralSecurityException e) { throw new RuntimeException(e); }
        }, "decrypt rejects password > 128 chars");

        // Wrong password & tamper detection
        expectThrowsWrapped(GeneralSecurityException.class, () -> {
            try { BackupCrypto.decrypt(legacyEnc, "sandi-salah-123".toCharArray()); }
            catch (GeneralSecurityException e) { throw new RuntimeExceptionWrapper(e); }
        }, "wrong password throws GeneralSecurityException");

        byte[] ct = Base64.getDecoder().decode(legacyEnc.ciphertextB64);
        ct[0] ^= 0x01;
        BackupCrypto.EncryptedEnvelope tampered = new BackupCrypto.EncryptedEnvelope(
            legacyEnc.kdfName, legacyEnc.iterations, legacyEnc.keyLength, legacyEnc.saltB64,
            legacyEnc.cipherName, legacyEnc.ivB64, legacyEnc.tagLength, Base64.getEncoder().encodeToString(ct)
        );
        expectThrowsWrapped(GeneralSecurityException.class, () -> {
            try { BackupCrypto.decrypt(tampered, "sandi-lama-kuat".toCharArray()); }
            catch (GeneralSecurityException e) { throw new RuntimeExceptionWrapper(e); }
        }, "tampered ciphertext throws GeneralSecurityException");

        // Finding #14: Imported rules MUST all be reset to false (never pre-armed)
        String safeAvatar = "avatar-12345678-1234-1234-1234-123456789abc.webp";
        BackupPolicy.BackupPayload ok = BackupPolicy.validate(
            validSamplePayload(safeAvatar, Collections.singletonMap(safeAvatar, sampleWebpBytes()))
        );
        expect(false, ok.settings.autoApprove, "autoApprove always false");
        expect(false, ok.settings.rules.get("weather"), "imported weather rule reset to false");
        expect(false, ok.settings.rules.get("time"), "imported time rule reset to false");
        expect(false, ok.settings.rules.get("math"), "imported math rule reset to false");
        expect(2, ok.accounts.size(), "2 accounts validated");
        expect(1, ok.avatars.size(), "1 webp avatar validated");

        // Export validation preserves valid rule flags for preview transparency
        BackupPolicy.BackupPayload exportOk = BackupPolicy.validateForExport(
            validSamplePayload(safeAvatar, Collections.singletonMap(safeAvatar, sampleWebpBytes()))
        );
        expect(true, exportOk.settings.rules.get("weather"), "export keeps valid rule flag");

        // Finding #21: Reject bidi/Cf chars in display/account/skill names & validate email format
        for (String badChar : new String[]{"\u202e", "\u202a", "\u2066", "\u2069", "\u200b", "\ufeff"}) {
            expectValidationFails(new BackupPolicy.BackupPayload(
                new BackupPolicy.SettingsData("Yons" + badChar, false, "grid", 2, false, false, Collections.emptyMap()),
                ok.accounts, ok.watched, ok.skills, Collections.emptyMap()
            ), "reject bidi/Cf in display name: U+" + Integer.toHexString(badChar.charAt(0)));

            expectValidationFails(new BackupPolicy.BackupPayload(
                ok.settings,
                List.of(new BackupPolicy.AccountData(1, "Akun" + badChar, "", 1, "")),
                Collections.emptyList(), Collections.emptyList(), Collections.emptyMap()
            ), "reject bidi/Cf in account name: U+" + Integer.toHexString(badChar.charAt(0)));

            expectValidationFails(new BackupPolicy.BackupPayload(
                ok.settings, ok.accounts, ok.watched,
                List.of(new BackupPolicy.SkillData("Skill" + badChar, "Isi valid", 0, Collections.emptyList(), 1)),
                Collections.emptyMap()
            ), "reject bidi/Cf in skill name: U+" + Integer.toHexString(badChar.charAt(0)));
        }

        for (String badEmail : new String[]{"bukan-email", "a@b", "a@.com", "@example.com", "a b@example.com", "a..b@example.com", "a@b..com", "a@b.c"}) {
            expect(false, BackupPolicy.isValidEmail(badEmail), "invalid email rejected: " + badEmail);
            expectValidationFails(new BackupPolicy.BackupPayload(
                ok.settings,
                List.of(new BackupPolicy.AccountData(1, "Akun", badEmail, 1, "")),
                Collections.emptyList(), Collections.emptyList(), Collections.emptyMap()
            ), "validate rejects invalid email: " + badEmail);
        }
        expect(true, BackupPolicy.isValidEmail("yons@example.com"), "valid email accepted");
        expect(true, BackupPolicy.isValidEmail("studio1@example.invalid"), "valid .invalid email accepted");

        // Original strict schema checks retained
        expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
            try { BackupPolicy.validateEnvelopeHeader("other-format", 1); }
            catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
        }, "unknown format rejected");
        expectThrowsWrapped(BackupPolicy.ValidationException.class, () -> {
            try { BackupPolicy.validateEnvelopeHeader(BackupPolicy.FORMAT, 99); }
            catch (BackupPolicy.ValidationException e) { throw new RuntimeExceptionWrapper(e); }
        }, "unsupported version rejected");

        for (String badAvatar : new String[]{
            "../avatar-12345678-1234-1234-1234-123456789abc.webp",
            "avatar-12345678-1234-1234-1234-123456789abc.png",
            "/etc/passwd",
            "avatar-bad.webp",
            "javascript:alert(1)",
            "avatar------------------------------------.webp"
        }) {
            expect(false, BackupPolicy.isSafeAvatarFilename(badAvatar), "bad avatar name: " + badAvatar);
            expectValidationFails(validSamplePayload(badAvatar, Collections.emptyMap()), "reject bad avatar " + badAvatar);
        }

        byte[] fakePng = new byte[]{(byte) 0x89, 'P', 'N', 'G', 0, 0, 0, 0, 0, 0, 0, 0};
        expectValidationFails(
            validSamplePayload(safeAvatar, Collections.singletonMap(safeAvatar, fakePng)),
            "reject non-webp avatar bytes"
        );
        expectValidationFails(
            validSamplePayload("", Collections.singletonMap(safeAvatar, sampleWebpBytes())),
            "reject unreferenced avatar"
        );

        Map<String, Boolean> badRules = new LinkedHashMap<>();
        badRules.put("payment", true);
        expectValidationFails(
            new BackupPolicy.BackupPayload(
                new BackupPolicy.SettingsData("Yons", false, "grid", 2, false, false, badRules),
                ok.accounts, ok.watched, ok.skills, Collections.emptyMap()
            ),
            "reject unknown Auto Approve rule"
        );

        expectValidationFails(
            new BackupPolicy.BackupPayload(
                ok.settings, ok.accounts, ok.watched,
                List.of(new BackupPolicy.SkillData("Skill", "abc\0def", 0, Collections.emptyList(), 1)),
                Collections.emptyMap()
            ),
            "reject skill text with NUL"
        );

        System.out.println("PASS: BackupCrypto 600k/210k/password (#15), rules reset (#14), bidi & email (#21)");
    }

    public static void main(String[] args) throws Exception {
        testVersionCompareAndUpdateGuards();
        testDownloadPolicy();
        testBackupExportStagingAndStreamClose();
        testBackupJsonStrictAndCapBeforeParse();
        testBackupCryptoAndPolicy();
        System.out.println("PASS: All Feature 1.3 + Audit Fix pure Java tests");
    }
}
