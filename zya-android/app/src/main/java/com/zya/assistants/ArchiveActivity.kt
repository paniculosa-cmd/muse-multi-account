package com.zya.assistants

import android.app.*
import android.os.Bundle
import android.view.ViewGroup
import android.widget.*

class ArchiveActivity:Activity(){
 override fun onCreate(b:Bundle?){super.onCreate(b);render()}
 override fun onResume(){super.onResume();render()}
 private fun render(){
  val root=LinearLayout(this).apply{orientation=1;setPadding(16,20,16,20)}
  root.addView(TextView(this).apply{text="ZYA · Arsip Chat";textSize=22f})
  val a=LocalChats.read(this)
  if(a.length()==0)root.addView(TextView(this).apply{text="Belum ada chat tersimpan."})
  for(i in a.length()-1 downTo 0){
   val x=a.optJSONObject(i)?:continue;val id=x.optString("id");val title=x.optString("title")
   val row=LinearLayout(this).apply{orientation=1}
   row.addView(TextView(this).apply{text="$title · ${x.optJSONArray("messages")?.length()?:0} pesan";textSize=16f})
   val actions=LinearLayout(this)
   actions.addView(Button(this).apply{text="Buka";isAllCaps=false;setOnClickListener{
    val arr=x.optJSONArray("messages")?:org.json.JSONArray()
    val text=(0 until arr.length()).mapNotNull{arr.optJSONObject(it)}.joinToString("\n\n"){"${it.optString("who")}:\n${it.optString("text")}"}
    AlertDialog.Builder(this@ArchiveActivity).setTitle(title).setMessage(text).setPositiveButton("Tutup",null).setNeutralButton("Hapus"){_,_->LocalChats.delete(this@ArchiveActivity,id);render()}.show()
   }},LinearLayout.LayoutParams(0,-2,1f))
   actions.addView(Button(this).apply{text="Hapus";isAllCaps=false;setOnClickListener{AlertDialog.Builder(this@ArchiveActivity).setMessage("Hapus chat permanen?").setNegativeButton("Batal",null).setPositiveButton("Hapus"){_,_->LocalChats.delete(this@ArchiveActivity,id);render()}.show()}},LinearLayout.LayoutParams(0,-2,1f))
   row.addView(actions);root.addView(row)
  }
  setContentView(ScrollView(this).apply{addView(root)})
 }
}