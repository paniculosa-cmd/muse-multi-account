package com.zya.assistants

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class MainActivity : Activity() {
    private val accountActivities = listOf(
        Account1Activity::class.java, Account2Activity::class.java,
        Account3Activity::class.java, Account4Activity::class.java,
        Account5Activity::class.java, Account6Activity::class.java,
        Account7Activity::class.java, Account8Activity::class.java,
        Account9Activity::class.java, Account10Activity::class.java
    )
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(12, 19, 34)
        window.navigationBarColor = Color.rgb(12, 19, 34)
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 36, 24, 24)
            setBackgroundColor(Color.rgb(12, 19, 34))
        }
        page.addView(TextView(this).apply {
            text = "ZYA"
            textSize = 34f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER_VERTICAL
        })
        page.addView(TextView(this).apply {
            text = "ZONE OF YOUR ASSISTANTS"
            textSize = 12f
            letterSpacing = .18f
            setTextColor(Color.rgb(151, 181, 230))
        })
        page.addView(TextView(this).apply {
            text = "\nYour AI. Your Team.\n\nKelola hingga 10 sesi Muse yang terisolasi. Setiap akun dibuka dalam proses Android dan penyimpanan WebView terpisah."
            textSize = 16f
            setTextColor(Color.WHITE)
        })
        page.addView(TextView(this).apply {
            text = "\nACCOUNT WORKSPACES"
            textSize = 13f
            setTextColor(Color.rgb(151, 181, 230))
        })
        accountActivities.forEachIndexed { index, cls ->
            page.addView(Button(this).apply {
                text = "Account ${index + 1}  ·  Buka Muse"
                isAllCaps = false
                setOnClickListener { startActivity(Intent(this@MainActivity, cls)) }
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = 8
            })
        }
        page.addView(TextView(this).apply {
            text = "\nAI TEAM CHAT · COMING NEXT\nChat bersama, peran Boss hingga Editor, arsip dan pengelolaan ruang akan ditambahkan setelah integrasi provider AI resmi ditentukan. Tidak ada kredensial yang dikirim ke server ZYA."
            textSize = 13f
            setTextColor(Color.LTGRAY)
        })
        setContentView(ScrollView(this).apply { addView(page) })
    }
}
