package com.zya.assistants

import android.app.*
import android.os.*
import android.view.ViewGroup
import android.widget.*
import org.json.*
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlin.concurrent.thread

data class Line(val who:String,val text:String)
object LocalChats {
    fun read(a:Activity)=runCatching{JSONArray(a.openFileInput("zya_chats.json").bufferedReader().use{it.readText()})}.getOrElse{JSONArray()}
    fun save(a:Activity,id:String,title:String,lines:List<Line>){
        val old=read(a); val out=JSONArray()
        for(i in 0 until old.length()){val x=old.optJSONObject(i)?:continue;if(x.optString("id")!=id)out.put(x)}
        val msgs=JSONArray(); lines.forEach{msgs.put(JSONObject().put("who",it.who).put("text",it.text))}
        out.put(JSONObject().put("id",id).put("title",title).put("messages",msgs).put("time",System.currentTimeMillis()))
        a.openFileOutput("zya_chats.json",Activity.MODE_PRIVATE).use{it.write(out.toString().toByteArray())}
    }
    fun delete(a:Activity,id:String){val old=read(a);val out=JSONArray();for(i in 0 until old.length()){val x=old.optJSONObject(i)?:continue;if(x.optString("id")!=id)out.put(x)};a.openFileOutput("zya_chats.json",Activity.MODE_PRIVATE).use{it.write(out.toString().toByteArray())}}
}
class ChatActivity:Activity(){
    private val roles=listOf("Boss","Deputy Boss","Manager","SPV","Team Leader","Copywriter","Designer","Video Editor")
    private val chosen=roles.toMutableSet()
    private val lines=mutableListOf<Line>(); private var id=UUID.randomUUID().toString(); private var title="Percakapan ZYA"
    private var endpoint="https://api.openai.com/v1/chat/completions"; private var model="gpt-4o-mini"; private var key=""
    private val handler=Handler(Looper.getMainLooper()); private lateinit var transcript:TextView; private lateinit var entry:EditText; private lateinit var status:TextView
    override fun onCreate(b:Bundle?){super.onCreate(b)
        val root=LinearLayout(this).apply{orientation=1;setPadding(14,16,14,14)}
        root.addView(TextView(this).apply{text="ZYA · AI TEAM CHAT";textSize=22f})
        status=TextView(this).apply{text="API key hanya berada di memori selama layar ini terbuka."};root.addView(status)
        val row=LinearLayout(this)
        row.addView(btn("Provider"){provider()},LinearLayout.LayoutParams(0,-2,1f))
        row.addView(btn("Pilih role"){pickRoles()},LinearLayout.LayoutParams(0,-2,1f))
        row.addView(btn("Chat baru"){newChat()},LinearLayout.LayoutParams(0,-2,1f))
        row.addView(btn("Hapus"){deleteChat()},LinearLayout.LayoutParams(0,-2,1f));root.addView(row)
        transcript=TextView(this).apply{textSize=14f};root.addView(ScrollView(this).apply{addView(transcript)},LinearLayout.LayoutParams(-1,0,1f))
        entry=EditText(this).apply{hint="Pesan untuk seluruh tim";minLines=2;maxLines=4};root.addView(entry)
        root.addView(btn("Kirim ke semua role"){send()});setContentView(root);render();provider()
    }
    private fun btn(t:String,f:()->Unit)=Button(this).apply{text=t;isAllCaps=false;setOnClickListener{f()}}
    private fun provider(){
        val box=LinearLayout(this).apply{orientation=1;setPadding(12,4,12,4)}
        val ep=EditText(this).apply{setText(endpoint);hint="HTTPS API endpoint"}
        val mo=EditText(this).apply{setText(model);hint="Model ID"}
        val ky=EditText(this).apply{hint="API key (tidak disimpan)";inputType=129}
        box.addView(ep);box.addView(mo);box.addView(ky)
        AlertDialog.Builder(this).setTitle("Provider OpenAI-compatible")
            .setMessage("Perlu API key dan billing provider. ChatGPT Go bukan kredit API. Pastikan endpoint HTTPS tepercaya.")
            .setView(box).setNegativeButton("Nanti",null).setPositiveButton("Simpan sesi"){_,_->
                val u=android.net.Uri.parse(ep.text.toString().trim())
                if(u.scheme!="https" || u.host.isNullOrBlank() || !u.userInfo.isNullOrBlank() || mo.text.isNullOrBlank() || ky.text.isNullOrBlank()) status.text="Endpoint HTTPS, model dan key wajib diisi."
                else {endpoint=ep.text.toString().trim();model=mo.text.toString().trim();key=ky.text.toString();status.text="Provider aktif untuk sesi ini."}
            }.show()
    }
    private fun pickRoles(){val arr=roles.map{chosen.contains(it)}.toBooleanArray();AlertDialog.Builder(this).setTitle("Pilih asisten grup").setMultiChoiceItems(roles.toTypedArray(),arr){_,i,v->if(v)chosen.add(roles[i])else chosen.remove(roles[i])}.setPositiveButton("Selesai",null).show()}
    private fun newChat(){if(lines.isNotEmpty())LocalChats.save(this,id,title,lines);lines.clear();id=UUID.randomUUID().toString();title="Percakapan ZYA";render()}
    private fun deleteChat(){AlertDialog.Builder(this).setMessage("Hapus chat aktif permanen?").setNegativeButton("Batal",null).setPositiveButton("Hapus"){_,_->LocalChats.delete(this,id);lines.clear();id=UUID.randomUUID().toString();title="Percakapan ZYA";render();status.text="Chat dihapus."}.show()}
    private fun send(){
        val prompt=entry.text.toString().trim();if(prompt.isEmpty())return
        if(key.isBlank()){provider();return};if(chosen.isEmpty()){status.text="Pilih minimal satu role.";return}
        entry.setText("");lines.add(Line("Kamu",prompt));if(lines.size==1)title=prompt.take(48);render();status.text="Tim sedang menjawab…"
        val hist=lines.toList();val rolesNow=chosen.toList();val ep=endpoint;val mdl=model;val secret=key
        thread {
            val answers=rolesNow.map{role->
                val msgs=JSONArray().put(JSONObject().put("role","system").put("content","Kamu adalah asisten AI ZYA dengan peran $role. Jawab Bahasa Indonesia, akurat, ringkas, dan sesuai peran. Jangan mengarang fakta."))
                hist.takeLast(16).forEach{if(it.who=="Kamu")msgs.put(JSONObject().put("role","user").put("content",it.text))else if(it.who.startsWith("AI ·"))msgs.put(JSONObject().put("role","assistant").put("content",it.text))}
                Line("AI · $role",callApi(ep,secret,mdl,msgs))
            }
            handler.post{lines.addAll(answers);LocalChats.save(this,id,title,lines);status.text="${answers.size} asisten membalas di grup yang sama.";render()}
        }
    }
    private fun callApi(ep:String,secret:String,mdl:String,msgs:JSONArray):String{
        var c:HttpURLConnection?=null
        return try{
            c=URL(ep).openConnection() as HttpURLConnection;c.connectTimeout=20000;c.readTimeout=45000;c.requestMethod="POST";c.doOutput=true
            c.setRequestProperty("Authorization","Bearer $secret");c.setRequestProperty("Content-Type","application/json")
            c.outputStream.use{it.write(JSONObject().put("model",mdl).put("messages",msgs).toString().toByteArray())}
            val code=c.responseCode;val raw=(if(code in 200..299)c.inputStream else c.errorStream).bufferedReader().use{it.readText()}
            if(code !in 200..299)"Provider error $code: ${raw.take(300)}" else JSONObject(raw).optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("message")?.optString("content")?.takeIf{it.isNotBlank()}?:"Respons provider kosong/tidak dikenal."
        }catch(e:Exception){"Koneksi gagal: ${e.message ?: "network error"}"}finally{c?.disconnect()}
    }
    private fun render(){transcript.text=lines.joinToString("\n\n"){"${it.who}:\n${it.text}"}}
    override fun onDestroy(){if(lines.isNotEmpty())LocalChats.save(this,id,title,lines);key="";super.onDestroy()}
}