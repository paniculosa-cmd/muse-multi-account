package com.zya.assistants

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView

abstract class MuseAccountActivity(private val slot: Int) : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Each account activity runs in its own manifest process. Set a unique WebView
        // data directory before constructing any WebView in that process.
        WebView.setDataDirectorySuffix("zya_account_$slot")
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val header = TextView(this).apply {
            text = "ZYA  ·  Account $slot"
            textSize = 18f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.rgb(12, 19, 34))
            gravity = Gravity.CENTER_VERTICAL
            setPadding(18, 16, 18, 16)
        }
        val web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.settings.javaScriptCanOpenWindowsAutomatically = false
        web.webViewClient = object : WebViewClient() {}
        web.webChromeClient = WebChromeClient()
        web.loadUrl("https://muse.ai/")
        root.addView(header)
        root.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
    }
    override fun onBackPressed() {
        val content = findViewById<android.view.ViewGroup>(android.R.id.content)
        val root = content.getChildAt(0) as? android.view.ViewGroup
        val browser = root?.getChildAt(1) as? WebView
        if (browser?.canGoBack() == true) browser.goBack() else super.onBackPressed()
    }
}
class Account1Activity : MuseAccountActivity(1)
class Account2Activity : MuseAccountActivity(2)
class Account3Activity : MuseAccountActivity(3)
class Account4Activity : MuseAccountActivity(4)
class Account5Activity : MuseAccountActivity(5)
class Account6Activity : MuseAccountActivity(6)
class Account7Activity : MuseAccountActivity(7)
class Account8Activity : MuseAccountActivity(8)
class Account9Activity : MuseAccountActivity(9)
class Account10Activity : MuseAccountActivity(10)
