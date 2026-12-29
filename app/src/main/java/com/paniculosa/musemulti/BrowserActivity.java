package com.paniculosa.musemulti;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.webkit.ValueCallback;

public abstract class BrowserActivity extends Activity {
    protected abstract int accountNumber();
    private WebView web;
    private EditText address;
    private ValueCallback<Uri[]> fileChooserCallback;
    private static final int FILE_CHOOSER_REQUEST = 1001;

    @Override public void onCreate(Bundle saved) {
        // Each account activity runs in its own Android process. Set its WebView data suffix
        // before creating any WebView in that process (Android 9/API 28+).
        if (Build.VERSION.SDK_INT >= 28) WebView.setDataDirectorySuffix("muse_account_" + accountNumber());
        super.onCreate(saved);
        getWindow().setStatusBarColor(Color.rgb(17,18,26));
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(8), dp(8), dp(8), dp(4));
        root.setBackgroundColor(Color.rgb(17,18,26));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        address = new EditText(this);
        address.setSingleLine(true);
        address.setText("https://muse.ai/");
        address.setHint("Masukkan alamat situs");
        address.setTextColor(Color.WHITE);
        address.setHintTextColor(0xFFB9BBC8);
        address.setSelectAllOnFocus(true);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xFFBFAEFF));
        bar.addView(address, new LinearLayout.LayoutParams(0, dp(48), 1));
        Button go = new Button(this); go.setText("Buka"); go.setAllCaps(false);
        bar.addView(go, new LinearLayout.LayoutParams(-2, dp(48)));
        root.addView(bar);

        TextView note = new TextView(this);
        note.setText("AKUN " + accountNumber() + " · Sesi browser terpisah");
        note.setTextColor(0xFFBFAEFF); note.setTextSize(12);
        root.addView(note);

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setDatabaseEnabled(true);
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString());
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) { address.setText(url); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (fileChooserCallback != null) fileChooserCallback.onReceiveValue(null);
                fileChooserCallback = callback;
                Intent intent = params.createIntent();
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                    return true;
                } catch (Exception e) {
                    fileChooserCallback = null;
                    Toast.makeText(BrowserActivity.this, "Pemilih file tidak tersedia", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout nav = new LinearLayout(this);
        Button back = new Button(this); back.setText("‹ Kembali"); back.setAllCaps(false);
        Button forward = new Button(this); forward.setText("Maju ›"); forward.setAllCaps(false);
        Button home = new Button(this); home.setText("Muse"); home.setAllCaps(false);
        nav.addView(back, new LinearLayout.LayoutParams(0, dp(48), 1));
        nav.addView(forward, new LinearLayout.LayoutParams(0, dp(48), 1));
        nav.addView(home, new LinearLayout.LayoutParams(0, dp(48), 1));
        root.addView(nav);
        setContentView(root);

        go.setOnClickListener(v -> loadAddress());
        address.setOnEditorActionListener((v, action, event) -> { if (action == EditorInfo.IME_ACTION_GO) { loadAddress(); return true; } return false; });
        back.setOnClickListener(v -> { if (web.canGoBack()) web.goBack(); });
        forward.setOnClickListener(v -> { if (web.canGoForward()) web.goForward(); });
        home.setOnClickListener(v -> web.loadUrl("https://muse.ai/"));
        web.loadUrl("https://www.google.com/");
    }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && fileChooserCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            fileChooserCallback.onReceiveValue(results);
            fileChooserCallback = null;
        }
    }
    private void loadAddress() {
        String s = address.getText().toString().trim();
        if (s.isEmpty()) return;
        if (!s.matches("(?i)^https?://.*")) s = "https://" + s;
        try { web.loadUrl(s); } catch (Exception e) { Toast.makeText(this, "Alamat tidak valid", Toast.LENGTH_SHORT).show(); }
    }
    @Override public void onBackPressed() { if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() {
        if (fileChooserCallback != null) { fileChooserCallback.onReceiveValue(null); fileChooserCallback = null; }
        if (web != null) { web.stopLoading(); web.destroy(); }
        super.onDestroy();
    }
    private int dp(int v) { return (int)(v * getResources().getDisplayMetrics().density + 0.5f); }
}
