package com.zya.assistants

import android.app.*
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.view.Gravity
import android.webkit.*
import android.widget.*

abstract class MuseAccountActivity(private val slot:Int):Activity() {
    private lateinit var web:WebView
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setDataDirectorySuffix("zya_account_$slot")
        val root=LinearLayout(this).apply { orientation=1 }
        root.addView(TextView(this).apply { text="ZYA · Account $slot · Muse"; textSize=17f; setTextColor(-1); setBackgroundColor(Color.rgb(12,19,34)); gravity=Gravity.CENTER_VERTICAL; setPadding(18,15,18,15) })
        web=WebView(this)
        web.settings.javaScriptEnabled=true
        web.settings.domStorageEnabled=true
        web.settings.allowFileAccess=false
        web.settings.allowContentAccess=false
        web.settings.javaScriptCanOpenWindowsAutomatically=false
        web.settings.setSupportMultipleWindows(false)
        web.settings.safeBrowsingEnabled=true
        web.settings.mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
        web.webViewClient=object:WebViewClient(){
            override fun shouldOverrideUrlLoading(v:WebView?,r:WebResourceRequest?):Boolean {
                val u=r?.url ?: return true
                return u.scheme!="https"
            }
        }
        web.webChromeClient=WebChromeClient()
        web.setDownloadListener { url,ua,_,mime,_ ->
            val u=runCatching { Uri.parse(url) }.getOrNull()
            if(u==null || u.scheme!="https" || u.host?.lowercase() !in setOf("muse.ai","www.muse.ai","cdn.muse.ai")) Toast.makeText(this,"Unduhan diblokir: domain tidak diizinkan.",Toast.LENGTH_LONG).show()
            else {
                val req=DownloadManager.Request(u).setMimeType(mime).addRequestHeader("User-Agent",ua ?: "").setTitle("ZYA Muse download").setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED).setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,"ZYA_${System.currentTimeMillis()}")
                (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
                Toast.makeText(this,"Unduhan dimulai.",Toast.LENGTH_SHORT).show()
            }
        }
        web.loadUrl("https://muse.ai/")
        root.addView(web,LinearLayout.LayoutParams(-1,0,1f)); setContentView(root)
    }
    override fun onBackPressed(){ if(::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed() }
    override fun onDestroy(){ if(::web.isInitialized){web.stopLoading();web.destroy()}; super.onDestroy() }
}
class Account1Activity:MuseAccountActivity(1)
class Account2Activity:MuseAccountActivity(2)
class Account3Activity:MuseAccountActivity(3)
class Account4Activity:MuseAccountActivity(4)
class Account5Activity:MuseAccountActivity(5)
class Account6Activity:MuseAccountActivity(6)
class Account7Activity:MuseAccountActivity(7)
class Account8Activity:MuseAccountActivity(8)
class Account9Activity:MuseAccountActivity(9)
class Account10Activity:MuseAccountActivity(10)