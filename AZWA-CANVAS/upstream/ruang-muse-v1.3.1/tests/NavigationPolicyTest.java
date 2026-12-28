package id.ruangmuse.hub;

public final class NavigationPolicyTest {
    private static void expect(Object expected, Object actual, String label) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(label + ": expected " + expected + ", got " + actual);
        }
    }

    public static void main(String[] args) {
        // Main-frame trusted Muse origins and about:blank pass.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(true, "https", "muse.ai", "muse.ai", null),
            "main-frame muse.ai");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(true, "https", "www.muse.ai", "www.muse.ai", null),
            "main-frame www.muse.ai");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(true, "about", null, null, null, "blank"),
            "main-frame about:blank");

        // Meta auth host completes Muse login: main-frame OTP POST and the
        // session bootstrap handoff must pass untouched (exact host only).
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(true, "https", "auth.meta.com", "auth.meta.com", null),
            "main-frame auth.meta.com login");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "auth.meta.com.evil.example", "auth.meta.com.evil.example", null),
            "main-frame auth suffix spoof");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "sub.auth.meta.com", "sub.auth.meta.com", null),
            "main-frame auth subdomain");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "auth.meta.com:8443", "auth.meta.com", null),
            "main-frame auth non-default port");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "http", "auth.meta.com", "auth.meta.com", null),
            "main-frame http auth");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "https", "user@auth.meta.com", "auth.meta.com", "user"),
            "main-frame userinfo auth");

        // Main-frame external HTTPS origins are blocked for dialog/record.
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "external.example", "external.example", null),
            "main-frame external https");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "sub.muse.ai", "sub.muse.ai", null),
            "main-frame subdomain");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "muse.ai.evil.example", "muse.ai.evil.example", null),
            "main-frame suffix spoof");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "muse.ai:8443", "muse.ai", null),
            "main-frame non-default port");

        // Main-frame http, userinfo, and non-https schemes are hard-blocked.
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "http", "external.example", "external.example", null),
            "main-frame http external");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "http", "muse.ai", "muse.ai", null),
            "main-frame http muse.ai");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "https", "user@muse.ai", "muse.ai", "user"),
            "main-frame userinfo muse.ai");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "https", "muse.ai@evil.example", "evil.example", "muse.ai"),
            "main-frame userinfo spoof");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "javascript", null, null, null),
            "main-frame javascript scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "file", "", "", null),
            "main-frame file scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "data", null, null, null),
            "main-frame data scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "data", null, null, null, "text/html,<h1>x</h1>"),
            "main-frame data html");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "blob", null, null, null, "https://muse.ai/550e8400-e29b-41d4-a716-446655440000"),
            "main-frame blob scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "about", null, null, null, "srcdoc"),
            "main-frame about:srcdoc");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "about", "blank", "blank", null, "//blank"),
            "main-frame about://blank");

        // Subresources (images, scripts, CSS, fetch/XHR) over HTTPS pass.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "cdn.muse.ai", "cdn.muse.ai", null),
            "subresource cdn https");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "api.muse.ai", "api.muse.ai", null),
            "subresource api https");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "fonts.gstatic.com", "fonts.gstatic.com", null),
            "subresource external https");

        // External HTTPS subframes (auth/captcha) pass without dialog.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "accounts.google.com", "accounts.google.com", null),
            "subframe external https auth");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "challenges.cloudflare.com", "challenges.cloudflare.com", null),
            "subframe external https captcha");

        // Subresources and subframes with data:, blob:, and about:blank pass.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "data", null, null, null),
            "subresource data scheme");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "data", null, null, null, "image/png;base64,iVBORw0KGgo="),
            "subresource data inline image");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "blob", null, null, null, "https://muse.ai/550e8400-e29b-41d4-a716-446655440000"),
            "subresource blob");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "about", null, null, null, "blank"),
            "subframe about:blank");

        // Subframes with other non-https schemes or userinfo are silently blocked.
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "http", "evil.example", "evil.example", null),
            "subframe http external");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "http", "muse.ai", "muse.ai", null),
            "subframe http muse.ai");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "https", "user@evil.example", "evil.example", "user"),
            "subframe userinfo");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "file", "", "", null),
            "subframe file scheme");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "javascript", null, null, null),
            "subframe javascript scheme");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "intent", "scan", "scan", null, "//scan"),
            "subframe intent scheme");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "about", null, null, null, "srcdoc"),
            "subframe about:srcdoc");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "about", "blank", "blank", null, "//blank"),
            "subframe about://blank");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "about", null, null, null),
            "subframe about without blank");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "data", "user@evil.example", "evil.example", "user", "//user@evil.example/x"),
            "subframe data userinfo");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "blob", "user@evil.example", "evil.example", "user", "//user@evil.example/x"),
            "subframe blob userinfo");

        // Canonical URL and one-time GET approval matching.
        String approved = NavigationPolicy.canonicalUrl("https", "Example.COM", "", null);
        String normalized = NavigationPolicy.canonicalUrl("https", "example.com", "/", null);
        expect("https://example.com/", approved, "canonical empty path");
        expect(true,
            NavigationPolicy.isApprovedMatch(approved, normalized, "GET", false),
            "approved GET matches normalized path");
        expect(false,
            NavigationPolicy.isApprovedMatch(approved, normalized, "POST", false),
            "POST never matches GET approval");
        expect(false,
            NavigationPolicy.isApprovedMatch(approved, normalized, null, false),
            "null/unknown method never matches GET approval");
        expect(false,
            NavigationPolicy.isApprovedMatch(approved, normalized, "", false),
            "blank/unknown method never matches GET approval");
        expect(false,
            NavigationPolicy.isApprovedMatch(approved, normalized, "GET", true),
            "expired approval rejected");
        expect(false,
            NavigationPolicy.isApprovedMatch(
                approved,
                NavigationPolicy.canonicalUrl("https", "example.com", "/other", null),
                "GET",
                false),
            "different path rejected");

        // Host label never leaks userinfo.
        expect("external.example",
            NavigationPolicy.hostLabel("https", "External.Example", -1, null),
            "standard https host label");
        expect("muse.ai:8443",
            NavigationPolicy.hostLabel("https", "muse.ai", 8443, null),
            "non-default port host label");
        expect("https://evil.example",
            NavigationPolicy.hostLabel("https", "evil.example", -1, "secret:pass"),
            "userinfo omitted from host label");
        expect("http://evil.example",
            NavigationPolicy.hostLabel("http", "evil.example", -1, null),
            "http scheme shown in host label");

        // Destination label displays host+path without leaking userinfo or control/bidi chars,
        // and indicates when a query string is present (?…).
        expect("github.com/yonschpnks/ruang-muse/releases",
            NavigationPolicy.destinationLabel("https", "GitHub.com", -1, null, "/yonschpnks/ruang-muse/releases"),
            "destination host+path");
        expect("example.com/",
            NavigationPolicy.destinationLabel("https", "example.com", -1, null, ""),
            "destination default root path");
        expect("https://evil.example/login",
            NavigationPolicy.destinationLabel("https", "evil.example", -1, "user:secret", "/login"),
            "destination omits userinfo");
        expect("example.com/ab",
            NavigationPolicy.destinationLabel("https", "example.com", -1, null, "/a\r\n\u202eb"),
            "destination strips control and bidi chars");
        expect("example.com/auth?\u2026",
            NavigationPolicy.destinationLabel("https", "example.com", -1, null, "/auth", "next=https://evil.test"),
            "destination marks query presence with ?…");
        expect("example.com/auth",
            NavigationPolicy.destinationLabel("https", "example.com", -1, null, "/auth", ""),
            "destination omits ?… for empty query");
        String longDest = NavigationPolicy.destinationLabel("https", "example.com", -1, null, "/" + "a".repeat(200));
        expect(120, longDest.length(), "destination truncated to 120 chars");
        expect(true, longDest.endsWith("\u2026"), "destination ends with ellipsis");
        String longDestQuery = NavigationPolicy.destinationLabel("https", "example.com", -1, null, "/" + "a".repeat(200), "token=1");
        expect(120, longDestQuery.length(), "destination with query truncated to 120 chars");
        expect(true, longDestQuery.endsWith("\u2026?\u2026"), "truncated destination preserves ?… marker");

        // Method classification (never mislabel unknown method as GET).
        expect(NavigationPolicy.RequestMethodKind.GET, NavigationPolicy.classifyMethod("GET"), "GET method");
        expect(NavigationPolicy.RequestMethodKind.GET, NavigationPolicy.classifyMethod("get"), "lowercase get method");
        expect(NavigationPolicy.RequestMethodKind.NON_GET, NavigationPolicy.classifyMethod("POST"), "POST method");
        expect(NavigationPolicy.RequestMethodKind.NON_GET, NavigationPolicy.classifyMethod("PUT"), "PUT method");
        expect(NavigationPolicy.RequestMethodKind.UNKNOWN, NavigationPolicy.classifyMethod(null), "null method is UNKNOWN");
        expect(NavigationPolicy.RequestMethodKind.UNKNOWN, NavigationPolicy.classifyMethod("   "), "blank method is UNKNOWN");
        expect("POST", NavigationPolicy.safeMethodLabel("post\r\n"), "safe method label");
        expect("tidak diketahui", NavigationPolicy.safeMethodLabel(null), "safe method label for null");

        // Bug #6 / Audit #24: New-window decision policy (zero dialog-less load paths;
        // unknown method treated identically to NON_GET / safest GET-only confirmation).
        for (NavigationPolicy.NewWindowAction action : NavigationPolicy.NewWindowAction.values()) {
            boolean isLoad = action.name().startsWith("CONFIRM_");
            expect(isLoad, NavigationPolicy.isNewWindowDialogAction(action),
                "every loadable new-window action must require dialog: " + action);
        }
        // Non-gesture and about:blank always ignored.
        expect(NavigationPolicy.NewWindowAction.IGNORE,
            NavigationPolicy.decideNewWindow(false, true, true, "https", "muse.ai", "muse.ai", null, null, "GET"),
            "non-gesture new window ignored");
        expect(NavigationPolicy.NewWindowAction.IGNORE,
            NavigationPolicy.decideNewWindow(true, true, true, "about", null, null, null, "blank", "GET"),
            "about:blank new window ignored");

        // Insecure schemes / userinfo always hard-blocked without dialog load option.
        expect(NavigationPolicy.NewWindowAction.BLOCK_INSECURE,
            NavigationPolicy.decideNewWindow(true, true, true, "http", "muse.ai", "muse.ai", null, null, "GET"),
            "http new window blocked");
        expect(NavigationPolicy.NewWindowAction.BLOCK_INSECURE,
            NavigationPolicy.decideNewWindow(true, true, true, "javascript", null, null, null, "alert(1)", "GET"),
            "javascript new window blocked");
        expect(NavigationPolicy.NewWindowAction.BLOCK_INSECURE,
            NavigationPolicy.decideNewWindow(true, true, true, "file", "", "", null, "/etc/hosts", "GET"),
            "file new window blocked");
        expect(NavigationPolicy.NewWindowAction.BLOCK_INSECURE,
            NavigationPolicy.decideNewWindow(true, true, true, "data", null, null, null, "text/html,<h1>x</h1>", "GET"),
            "data new window blocked");
        expect(NavigationPolicy.NewWindowAction.BLOCK_INSECURE,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "user@muse.ai", "muse.ai", "user", null, "GET"),
            "userinfo new window blocked");

        // Trusted Muse new windows ALWAYS require dialog (never silent load), and unknown == NON_GET.
        expect(NavigationPolicy.NewWindowAction.CONFIRM_TRUSTED_GET,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "muse.ai", "muse.ai", null, null, "GET"),
            "trusted new window GET requires confirmation dialog");
        expect(NavigationPolicy.NewWindowAction.CONFIRM_TRUSTED_GET,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "www.muse.ai", "www.muse.ai", null, null, "get"),
            "trusted www new window GET requires confirmation dialog");
        expect(NavigationPolicy.NewWindowAction.CONFIRM_TRUSTED_GET_ONLY,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "muse.ai", "muse.ai", null, null, "POST"),
            "trusted new window form POST requires GET-only confirmation");
        expect(NavigationPolicy.NewWindowAction.CONFIRM_TRUSTED_GET_ONLY,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "muse.ai", "muse.ai", null, null, null),
            "trusted new window unknown(null) method treated safest like NON_GET");
        expect(NavigationPolicy.NewWindowAction.CONFIRM_TRUSTED_GET_ONLY,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "muse.ai", "muse.ai", null, null, "   "),
            "trusted new window unknown(blank) method treated safest like NON_GET");
        expect(NavigationPolicy.NewWindowAction.IGNORE,
            NavigationPolicy.decideNewWindow(true, false, true, "https", "muse.ai", "muse.ai", null, null, "GET"),
            "trusted new window hidden session never loads silently");
        expect(NavigationPolicy.NewWindowAction.IGNORE,
            NavigationPolicy.decideNewWindow(true, true, false, "https", "muse.ai", "muse.ai", null, null, "GET"),
            "trusted new window when modal busy never loads silently");

        // External HTTPS new windows ALWAYS require external dialog; unknown == NON_GET; busy/hidden recorded.
        expect(NavigationPolicy.NewWindowAction.CONFIRM_EXTERNAL_GET,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "example.com", "example.com", null, null, "GET"),
            "external new window GET requires dialog");
        expect(NavigationPolicy.NewWindowAction.CONFIRM_EXTERNAL_GET_ONLY,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "example.com", "example.com", null, null, "POST"),
            "external new window form POST requires GET-only dialog");
        expect(NavigationPolicy.NewWindowAction.CONFIRM_EXTERNAL_GET_ONLY,
            NavigationPolicy.decideNewWindow(true, true, true, "https", "example.com", "example.com", null, null, null),
            "external new window unknown(null) method treated safest like NON_GET");
        expect(NavigationPolicy.NewWindowAction.BLOCK_RECORD,
            NavigationPolicy.decideNewWindow(true, false, true, "https", "example.com", "example.com", null, null, "POST"),
            "external new window hidden session recorded as blocked");
        expect(NavigationPolicy.NewWindowAction.BLOCK_RECORD,
            NavigationPolicy.decideNewWindow(true, true, false, "https", "example.com", "example.com", null, null, "GET"),
            "external new window modal busy recorded as blocked");

        // Dialog wording clearly distinguishes POST and UNKNOWN and guarantees GET-only disclosure.
        String trustedGetMsg = NavigationPolicy.trustedNewWindowMessage("Tim", "muse.ai/doc?\u2026", "GET");
        expect(true, trustedGetMsg.contains("muse.ai/doc?\u2026") && trustedGetMsg.contains("GET")
            && trustedGetMsg.contains("tanpa mengirim data formulir"), "trusted GET dialog message");
        String trustedPostMsg = NavigationPolicy.trustedNewWindowMessage("Tim", "muse.ai/submit", "POST");
        expect(true, trustedPostMsg.contains("POST") && trustedPostMsg.contains("tanpa mengirim data formulir"),
            "trusted POST dialog message");
        String trustedUnknownMsg = NavigationPolicy.trustedNewWindowMessage("Tim", "muse.ai/submit", null);
        expect(true, trustedUnknownMsg.contains("tidak diketahui") && trustedUnknownMsg.contains("POST")
            && trustedUnknownMsg.contains("tanpa mengirim data formulir"), "trusted UNKNOWN dialog message");
        String extPostMsg = NavigationPolicy.externalNavigationMessage("Tim", "ext.example/pay", "POST");
        expect(true, extPostMsg.contains("POST") && extPostMsg.contains("tanpa mengirim data formulir"),
            "external POST dialog message");
        String extUnknownMsg = NavigationPolicy.externalNavigationMessage("Tim", "ext.example/pay", null);
        expect(true, extUnknownMsg.contains("tidak diketahui") && extUnknownMsg.contains("POST")
            && extUnknownMsg.contains("tanpa mengirim data formulir"), "external UNKNOWN dialog message");

        // Audit C2: about:blank transport close must not show misleading timeout toast.
        expect(true, NavigationPolicy.shouldToastTransportTimeout(false, true),
            "timeout toast allowed when non-blank transport stalled on visible session");
        expect(false, NavigationPolicy.shouldToastTransportTimeout(true, true),
            "timeout toast suppressed when transport was about:blank");
        expect(false, NavigationPolicy.shouldToastTransportTimeout(false, false),
            "timeout toast suppressed when session is not active/visible");
        expect(false, NavigationPolicy.shouldToastTransportTimeout(true, false),
            "timeout toast suppressed for about:blank on hidden session");

        // Audit C3: BLOCK_RECORD feedback consistent whenever activity is resumed (both hidden & modal-busy).
        expect(true, NavigationPolicy.shouldToastBlockedNewWindow(true),
            "BLOCK_RECORD toasts when activity is resumed (hidden or modal-busy)");
        expect(false, NavigationPolicy.shouldToastBlockedNewWindow(false),
            "BLOCK_RECORD does not toast when activity is paused");

        System.out.println("PASS: NavigationPolicy intercept, subframe, canonical URL, destination label (?…), method kind, new-window policy, transport/BLOCK_RECORD feedback, and approval cases");
    }
}
