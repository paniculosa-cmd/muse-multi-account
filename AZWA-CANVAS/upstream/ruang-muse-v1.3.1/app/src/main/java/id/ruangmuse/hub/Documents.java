package id.ruangmuse.hub;

import android.app.Activity;
import android.content.*;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

final class Documents {
    private static final int CHAT=710, BROADCAST=711, SKILL=712, AVATAR=714;
    private static final int LIMIT = 24 * 1024 * 1024;
    private final MainActivity activity;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private ValueCallback<Uri[]> callback;
    private WebView source;
    private int request;
    private boolean multiple,reading;
    private String selection="";
    private List<Attachment> staged=Collections.emptyList();

    static final class Attachment {
        final String name,type;
        final List<String> chunks;
        Attachment(String name,String type,List<String> chunks){
            this.name=name; this.type=type; this.chunks=chunks;
        }
    }
    Documents(MainActivity activity){ this.activity=activity; }

    WebChromeClient chrome(){
        return new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                      FileChooserParams params){
                return handleFileChooser(view, result, params);
            }
        };
    }

    boolean handleFileChooser(WebView view, ValueCallback<Uri[]> result,
                              WebChromeClient.FileChooserParams params){
        if(request!=0 || !view.isShown() || !Muse.trusted(view)){
            result.onReceiveValue(null);
            return true;
        }
        source=view;
        callback=result;
        multiple=params.getMode()==WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        LinkedHashSet<String> accepts=new LinkedHashSet<>();
        for (String group:params.getAcceptTypes()) {
            if(group==null)continue;
            for(String part:group.split(",")){
                String mime=part.trim().toLowerCase(Locale.ROOT);
                if(mime.startsWith("."))mime=MimeTypeMap.getSingleton().getMimeTypeFromExtension(mime.substring(1));
                if(mime!=null && mime.contains("/")) accepts.add(mime);
            }
        }
        if(params.isCaptureEnabled())activity.toast("Pilih foto atau video yang sudah disimpan.");
        else if(accepts.isEmpty()&&params.getAcceptTypes().length>0)
            activity.toast("Pilih tipe berkas yang didukung Muse.");
        pick(CHAT,accepts.toArray(new String[0]),multiple);
        return true;
    }
    void chooseAvatar(){
        if(request==0 && !reading) pick(AVATAR,new String[]{"image/*"},false);
        else activity.toast("Tunggu pemilihan berkas selesai.");
    }
    // Store only a reduced copy. The dashboard can read these through its
    // private, local origin. The photo picker grant need not persist.
    private String avatar(Uri uri) throws IOException {
        ImageDecoder.Source input=ImageDecoder.createSource(activity.getContentResolver(),uri);
        Bitmap picture=ImageDecoder.decodeBitmap(input,(decoder,info,source)->{
            int w=info.getSize().getWidth(),h=info.getSize().getHeight();
            if(w<=0||h<=0||w>65535||h>65535) throw new IllegalArgumentException();
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            float scale=Math.min(1f,512f/Math.max(w,h));
            decoder.setTargetSize(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
        });
        int w=picture.getWidth(),h=picture.getHeight(),side=Math.min(w,h);
        Bitmap crop=Bitmap.createBitmap(picture,(w-side)/2,(h-side)/2,side,side);
        Bitmap thumbnail=Bitmap.createScaledBitmap(crop,192,192,true);
        String name="avatar-"+UUID.randomUUID()+".webp";
        try(OutputStream out=activity.openFileOutput(name,Context.MODE_PRIVATE)){
            if(!thumbnail.compress(Bitmap.CompressFormat.WEBP,90,out))throw new IOException();
        }
        return name;
    }
    void choose(boolean skill) {
        if (request!=0 || reading) {activity.toast("Tunggu pemilihan berkas selesai.");return;}
        pick(skill?SKILL:BROADCAST,new String[0],!skill);
    }
    private void pick(int code,String[] types,boolean many){
        request=code;
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(types.length==1?types[0]:"*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,many)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if(types.length>1)i.putExtra(Intent.EXTRA_MIME_TYPES,types);
        try {activity.startActivityForResult(i,code);}
        catch(ActivityNotFoundException | SecurityException ex){
            result(code,Activity.RESULT_CANCELED,null);
            activity.toast("Pemilih berkas Android tidak tersedia.");
        }
    }
    private void finishChat(Uri[] uris) {
        ValueCallback<Uri[]> cb=callback;
        callback=null;source=null;
        if(cb!=null)cb.onReceiveValue(uris);
    }
    void cancel(WebView v){ if(source==v)finishChat(null); }
    void close(){finishChat(null);clear();io.shutdownNow();}
    void clear(){selection="";staged=Collections.emptyList();}
    List<Attachment> take(String token){
        if(token.isEmpty())return Collections.emptyList();
        if(!selection.equals(token))return null;
        List<Attachment> files=staged;
        clear();
        return files;
    }
    void result(int code,int status,Intent data) {
        if(request==0 || code!=request)return;
        request=0;
        LinkedHashSet<Uri> uris=new LinkedHashSet<>();
        if(status==Activity.RESULT_OK && data!=null) {
            if(data.getData()!=null)uris.add(data.getData());
            ClipData items=data.getClipData();
            if(items!=null)for(int i=0;i<items.getItemCount();i++)uris.add(items.getItemAt(i).getUri());
        }
        boolean invalid=uris.removeIf(u->u==null || !"content".equals(u.getScheme()) || u.getAuthority()==null);
        if(code==CHAT){
            if(source==null || !Muse.trusted(source) || uris.isEmpty())finishChat(null);
            else finishChat(multiple?uris.toArray(new Uri[0]):new Uri[]{uris.iterator().next()});
            return;
        }
        if(status!=Activity.RESULT_OK)return;
        if(code==BROADCAST)clear();
        if(uris.isEmpty()||invalid){
            if(code==AVATAR)activity.toast("Gambar tidak dapat dibaca.");
            else activity.event(Muse.json("kind","fileError","skill",code==SKILL,
                "message","Berkas tidak dapat dibaca. Pilih lagi melalui pemilih Android."));
            return;
        }
        reading=true;
        if(code!=AVATAR) activity.event(Muse.json("kind","reading"));
        io.execute(()->{
            String processing="";
            try{
                if(code==AVATAR){
                    String name=avatar(uris.iterator().next());
                    activity.runOnUiThread(()->{
                        reading=false;
                        activity.event(Muse.json("kind","avatar","name",name));
                    });
                    return;
                }
                if(uris.size()>10)throw new IOException();
                ContentResolver resolver=activity.getContentResolver();
                List<Attachment> files=new ArrayList<>();
                JSONArray names=new JSONArray();
                int total=0;
                String skill="";
                for(Uri u:uris){
                    String name="berkas-"+(files.size()+1);
                    try(Cursor c=resolver.query(u,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
                        if(c!=null && c.moveToFirst() && c.getString(0)!=null)name=c.getString(0);
                    }
                    name=name.replaceAll("[\\p{Cntrl}/]","_");
                    processing=name;
                    if(names.toString().length()>10000||name.length()>255||name.trim().isEmpty())throw new IOException();
                    for(Attachment prev:files)if(prev.name.equalsIgnoreCase(name))throw new IOException();
                    String type=resolver.getType(u);
                    if(type==null)type="application/octet-stream";
                    if(code==BROADCAST && (type.startsWith("video/")||name.toLowerCase(Locale.ROOT).matches(".*[.](mp4|mov|mkv|3gp|webm|avi|m4v)")))throw new IOException();
                    List<String> chunks=new ArrayList<>();
                    ByteArrayOutputStream text=new ByteArrayOutputStream();
                    try(InputStream in=resolver.openInputStream(u)){
                        if(in==null)throw new IOException();
                        byte[] bytes=new byte[65536];int n;
                        while((n=in.read(bytes))!=-1){
                            total+=n;
                            if(total>(code==SKILL?140000:LIMIT) || Thread.currentThread().isInterrupted())throw new IOException();
                            if(code==SKILL)text.write(bytes,0,n);
                            else chunks.add(Base64.encodeToString(bytes,0,n,Base64.NO_WRAP));
                        }
                    }
                    if(code==SKILL){
                        if(!name.toLowerCase(Locale.ROOT).matches(".*[.](md|txt)"))throw new IOException();
                        skill=text.toString("UTF-8");
                        if(skill.trim().isEmpty()||skill.length()>35000||skill.indexOf(0)>=0)throw new IOException();
                        break;
                    }
                    if(chunks.isEmpty())throw new IOException();
                    files.add(new Attachment(name,type,chunks));
                    names.put(name);
                }
                final String body=skill;
                activity.runOnUiThread(()->{
                    reading=false;
                    if(activity.isDestroyed())return;
                    if(code==SKILL)activity.event(Muse.json("kind","skillFile","text",body));
                    else {
                        selection=UUID.randomUUID().toString();staged=files;
                        activity.event(Muse.json("kind","files","token",selection,"names",names));
                    }
                });
            }catch(Exception ex){
                final String reason=processing.isEmpty()?"":processing.substring(0,Math.min(64,processing.length()))+" · ";
                activity.runOnUiThread(()->{
                    reading=false;
                    if(code==AVATAR){activity.toast("Gambar tidak dapat dibaca. Coba foto lain.");return;}
                    activity.event(Muse.json("kind","fileError","skill",code==SKILL,"message",code==SKILL?
                        "Pilih .md atau .txt hingga 35.000 karakter.":reason+"Pilihan dibatalkan. Pilih hingga 10 gambar atau dokumen yang tidak kosong, nama berbeda, total 24 MB."));
                });
            }
        });
    }
}
