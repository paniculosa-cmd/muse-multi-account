package com.zya.assistants

import android.app.Activity
import android.os.Bundle
import android.widget.*

class UsageActivity:Activity(){
 override fun onCreate(b:Bundle?){super.onCreate(b)
  val p=getSharedPreferences("zya_usage",MODE_PRIVATE)
  val root=LinearLayout(this).apply{orientation=1;setPadding(20,24,20,20)}
  root.addView(TextView(this).apply{text="ZYA · Token & Usage";textSize=22f})
  root.addView(TextView(this).apply{text="Belum ada endpoint Muse live yang terverifikasi. Ini buku catatan manual lokal, bukan saldo otomatis."})
  val slot=EditText(this).apply{hint="Nomor akun 1–10";inputType=2;setText(p.getString("slot","1"))}
  val balance=EditText(this).apply{hint="Saldo / kuota (manual)";inputType=2;setText(p.getString("balance",""))}
  val note=EditText(this).apply{hint="Catatan pemeriksaan";setText(p.getString("note",""))}
  root.addView(slot);root.addView(balance);root.addView(note)
  root.addView(Button(this).apply{text="Simpan catatan";isAllCaps=false;setOnClickListener{
   val n=slot.text.toString().toIntOrNull()
   if(n==null||n !in 1..10||balance.text.isBlank())note.error="Isi akun 1–10 dan saldo."
   else{p.edit().putString("slot",slot.text.toString()).putString("balance",balance.text.toString()).putString("note",note.text.toString()).apply();Toast.makeText(this@UsageActivity,"Disimpan di perangkat",Toast.LENGTH_SHORT).show()}
  }})
  setContentView(ScrollView(this).apply{addView(root)})
 }
}