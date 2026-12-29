package com.zya.assistants

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.ViewGroup
import android.widget.*

class MainActivity : Activity() {
    private val slots = listOf(Account1Activity::class.java, Account2Activity::class.java, Account3Activity::class.java, Account4Activity::class.java, Account5Activity::class.java, Account6Activity::class.java, Account7Activity::class.java, Account8Activity::class.java, Account9Activity::class.java, Account10Activity::class.java)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(12,19,34); window.navigationBarColor = Color.rgb(12,19,34)
        val page = LinearLayout(this).apply { orientation=1; setPadding(22,30,22,28); setBackgroundColor(Color.rgb(12,19,34)) }
        page.addView(TextView(this).apply { text="ZYA"; textSize=34f; setTextColor(-1) })
        page.addView(TextView(this).apply { text="ZONE OF YOUR ASSISTANTS · Your AI. Your Team."; setTextColor(0xff97b5e6.toInt()) })
        page.addView(TextView(this).apply { text="\nDashboard\n10 ruang Muse terpisah. Login langsung di situs Muse."; textSize=15f; setTextColor(-1) })
        add(page,"AI Team Chat · satu ruang bersama",ChatActivity::class.java)
        add(page,"Token & Usage · catatan manual",UsageActivity::class.java)
        add(page,"Arsip Chat · buka / hapus",ArchiveActivity::class.java)
        page.addView(TextView(this).apply { text="\nACCOUNT MANAGER"; setTextColor(0xff97b5e6.toInt()) })
        slots.forEachIndexed { i,c -> page.addView(Button(this).apply { text="Account ${i+1} · Buka Muse"; isAllCaps=false; setOnClickListener { startActivity(Intent(this@MainActivity,c)) } }) }
        page.addView(TextView(this).apply { text="\nTidak ada Accessibility Service, cookie export, ad tracking, atau remote code loader."; setTextColor(0xffcccccc.toInt()) })
        setContentView(ScrollView(this).apply { addView(page) })
    }
    private fun add(parent:LinearLayout,label:String,cls:Class<*>) { parent.addView(Button(this).apply { text=label; isAllCaps=false; setOnClickListener { startActivity(Intent(this@MainActivity,cls)) } },LinearLayout.LayoutParams(-1,-2)) }
}