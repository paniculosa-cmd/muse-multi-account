package id.ruangmuse.hub;

import android.net.Uri;
import android.os.*;
import android.webkit.*;
import java.io.*;
import java.security.SecureRandom;
import java.util.*;
import java.util.function.Consumer;
import org.json.*;

final class Muse {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final class Bridge {
        final String slot = "__rm_" + randomHex(16);
        final String probe = randomHex(16);
        final String proof = randomHex(16);
        final String nonce = randomHex(32);
        boolean compromised;
    }
    private final MainActivity activity;
    private final Map<String,WebView> sessions;
    private final Map<WebView,Bridge> bridges = new WeakHashMap<>();
    private final Map<String,Delivery> deliveries=new LinkedHashMap<>();
    private final Map<String,String> snapshots=new HashMap<>();
    private final Handler main=new Handler(Looper.getMainLooper());
    private final String script;
    private boolean stopped, paused=true;
    private int generation, cycle;
    private final Map<String,String> inspections=new HashMap<>(), tickets=new HashMap<>();
    JSONArray categories=new JSONArray();

    static JSONObject json(Object... fields){
        JSONObject out=new JSONObject();
        try{
            for(int i=0;i<fields.length;i+=2)out.put((String)fields[i],fields[i+1]);
        }catch(JSONException e){throw new IllegalArgumentException(e);}
        return out;
    }

    Muse(MainActivity activity,Map<String,WebView> sessions){
        this.activity=activity;
        this.sessions=sessions;
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(activity.getAssets().open("muse.js"),"UTF-8"))){
            StringBuilder text=new StringBuilder();
            String line;
            while((line=reader.readLine())!=null)text.append(line).append('\n');
            script=text.toString();
        }catch(IOException ex){throw new IllegalStateException(ex);}

    }
    private static String randomHex(int bytes) {
        byte[] raw = new byte[bytes];
        RANDOM.nextBytes(raw);
        StringBuilder hex = new StringBuilder(bytes * 2);
        for (byte b : raw) {
            hex.append(Character.forDigit((b >>> 4) & 0xf, 16));
            hex.append(Character.forDigit(b & 0xf, 16));
        }
        return hex.toString();
    }
    static boolean trusted(WebView view){
        if(view==null||view.getUrl()==null)return false;
        Uri uri=Uri.parse(view.getUrl());
        return NavigationPolicy.isTrustedOrigin(uri.getScheme(),uri.getAuthority(),uri.getUserInfo());
    }
    void install(WebView view){
        if(!trusted(view))return;
        Bridge bridge=bridges.get(view);
        if(bridge==null){
            bridge=new Bridge();
            bridges.put(view,bridge);
        }
        if(bridge.compromised)return;
        final Bridge current=bridge;
        String slot=JSONObject.quote(current.slot);
        String probe=JSONObject.quote(current.probe);
        String proof=JSONObject.quote(current.proof);
        String nonce=JSONObject.quote(current.nonce);
        // Use a per-page random global property and probe/proof ownership verification
        // so pre-planted page globals never receive the nonce or request payload.
        String code="(()=>{\"use strict\";"+
            "if(!['https://muse.ai','https://www.muse.ai'].includes(location.origin)||top!==self)return 'origin';"+
            "const d=Object.getOwnPropertyDescriptor(window,"+slot+");"+
            "if(d){if(typeof d.value==='function'&&!d.writable&&!d.configurable){"+
            "try{if(d.value("+probe+")==="+proof+")return 'ok';}catch(e){}}return 'conflict';}"+
            "const init=(\n"+script+"\n);"+
            "return init("+slot+","+probe+","+proof+","+nonce+")?'ok':'conflict';})()";
        view.evaluateJavascript(code,raw->{
            if("\"conflict\"".equals(raw))current.compromised=true;
        });
    }
    void resume(){
        if(stopped||!paused)return;
        paused=false;
        cycle=0;
        main.post(this::poll);
    }
    void pause(){
        paused=true;
        generation++;
        main.removeCallbacksAndMessages(null);
        snapshots.clear();
        cancelInspection();
        for(Delivery d:new ArrayList<>(deliveries.values()))d.end("changed");
    }
    void close(){
        stopped=true;
        main.removeCallbacksAndMessages(null);
        deliveries.clear();
        bridges.clear();
    }
    private void invalidate(String key){
        snapshots.remove(key);
        tickets.remove(key);
        Delivery d=deliveries.get(key);
        if(d!=null)d.end("changed");
    }
    void navigation(String key){
        WebView v=sessions.get(key);
        if(v!=null)bridges.remove(v);
        invalidate(key);
        activity.event(json("kind","paused","key",key));
    }
    void detach(String key){
        inspections.remove(key);
        bridges.keySet().retainAll(sessions.values());
        invalidate(key);
    }
    void cancelInspection(){
        inspections.clear();
        tickets.clear();
    }
    void inspect(String key,String review){
        tickets.remove(key);
        inspections.put(key,review);
        inspect(key,review,sessions.get(key),24);
    }
    private void inspect(String key,String review,WebView v,int left){
        if(stopped||paused||!review.equals(inspections.get(key))||v!=sessions.get(key))return;
        if(v==null||left<=0||sending(key)){
            inspected(key,review,json("status",sending(key)?"busy":"manual"));
            return;
        }
        Runnable retry=()->inspect(key,review,v,left-1);
        if(v.getUrl()==null||"about:blank".equals(v.getUrl())||v.getProgress()<100){
            main.postDelayed(retry,500);
            return;
        }
        int epoch=generation;
        call(v,json("op","inspect","idle",!sending(key)),reply->{
            if(paused||epoch!=generation||sessions.get(key)!=v||!review.equals(inspections.get(key)))return;
            if("wait".equals(reply)||"missing".equals(reply)){
                if("missing".equals(reply))install(v);
                main.postDelayed(retry,500);
            }else if(reply instanceof JSONObject data && data.toString().length()<1024 &&
                !data.optString("account").isEmpty()&&!data.optString("thread").isEmpty()&&
                data.optString("ticket").matches("[a-f0-9-]{36}")){
                tickets.put(key,data.optString("ticket"));
                inspected(key,review,data);
            }else inspected(key,review,json("status",reply instanceof String?reply:"manual"));
        });
    }
    private void inspected(String key,String review,JSONObject data){
        inspections.remove(key);
        activity.event(json("kind","inspection","key",key,"review",review,"data",data));
    }
    boolean sending(String key){return deliveries.containsKey(key);}
    void diagnose(){
        for(Map.Entry<String,WebView> entry:sessions.entrySet()){
            String key=entry.getKey();
            WebView view=entry.getValue();
            if(!trusted(view)){
                activity.event(json("kind","diagnostic","key",key,"data",json("reason","blocked")));
                continue;
            }
            if(view.getProgress()<100){
                activity.event(json("kind","diagnostic","key",key,"data",json("reason","loading")));
                continue;
            }
            install(view);
            call(view,json("op","diagnose"),reply->{
                if(stopped||sessions.get(key)!=view)return;
                JSONObject result=reply instanceof JSONObject data && data.toString().length()<1024?
                    data:json("reason","missing");
                activity.event(json("kind","diagnostic","key",key,"data",result));
            });
        }
    }
    private void poll(){
        if(stopped||paused)return;
        int epoch=generation;
        boolean all=cycle++%3==0;
        for(Map.Entry<String,WebView> entry:sessions.entrySet()){
            WebView v=entry.getValue(); String key=entry.getKey();
            if(!trusted(v)||(!all&&!v.isShown()))continue;
            call(v,json("op","snapshot","enabled",activity.automationAllowed(v)?categories:new JSONArray()),reply->{
                if(stopped||paused||epoch!=generation||sessions.get(key)!=v)return;
                if("missing".equals(reply)){install(v);return;}
                if(!(reply instanceof JSONObject data)||data.toString().length()>16384)return;
                String snapshot=data.toString();
                if(!snapshot.equals(snapshots.put(key,snapshot)))
                    activity.event(json("kind","snapshot","key",key,"data",data));
            });
        }
        main.postDelayed(this::poll,3000);
    }

    private void call(WebView view,JSONObject args,Consumer<Object> done){
        if(!trusted(view)){done.accept("blocked");return;}
        Bridge bridge=bridges.get(view);
        if(bridge==null){done.accept("missing");return;}
        if(bridge.compromised){done.accept("blocked");return;}
        JSONObject payload=new JSONObject();
        try{
            for(Iterator<String> it=args.keys();it.hasNext();){
                String k=it.next();
                payload.put(k,args.get(k));
            }
            payload.put("nonce",bridge.nonce);
        }catch(JSONException e){
            done.accept("invalid");
            return;
        }
        String value=payload.toString().replace("\u2028","\\u2028").replace("\u2029","\\u2029");
        String slot=JSONObject.quote(bridge.slot);
        String probe=JSONObject.quote(bridge.probe);
        String proof=JSONObject.quote(bridge.proof);
        String code="(()=>{\"use strict\";"+
            "if(!['https://muse.ai','https://www.muse.ai'].includes(location.origin)||top!==self)return 'blocked';"+
            "const d=Object.getOwnPropertyDescriptor(window,"+slot+");"+
            "if(!d)return 'missing';"+
            "if(typeof d.value!=='function'||d.writable||d.configurable)return 'blocked';"+
            "try{if(d.value("+probe+")!=="+proof+")return 'blocked';"+
            "return d.value("+value+");}catch(e){return 'invalid';}})()";
        view.evaluateJavascript(code,raw->{
            Object data;
            try{ data=new JSONTokener(raw==null?"null":raw).nextValue(); }
            catch(JSONException e){ data="invalid"; }
            if(!stopped)done.accept(data);
        });
    }
    void submit(String key,String batch,String text,List<Documents.Attachment> files,String ticket) {
        if(stopped||paused||ticket.isEmpty()||!ticket.equals(tickets.remove(key))){
            report(key,batch,"changed");
            return;
        }
        if(files==null||!sessions.containsKey(key)||deliveries.containsKey(key)){
            report(key,batch,files==null?"attachment":deliveries.containsKey(key)?"busy":"lost");
            return;
        }
        Delivery d=new Delivery(key,batch,text,files,ticket);
        deliveries.put(key,d);
        pump();
    }
    private void pump(){
        if(stopped||paused)return;
        int running=0;
        boolean upload=false;
        for(Delivery d:deliveries.values())if(d.started){running++;upload|=!d.files.isEmpty();}
        for(Delivery d:new ArrayList<>(deliveries.values())){
            if(running>=2)return;
            if(d.started||(upload&&!d.files.isEmpty()))continue;
            running++;
            upload|=!d.files.isEmpty();
            d.start();
        }
    }
    private void report(String key,String batch,String status){
        activity.event(json("kind","delivery","key",key,"batch",batch,"status",status));
    }

    private final class Delivery {
        final String key,batch,text,ticket;
        final String id=UUID.randomUUID().toString();
        final WebView view;
        final List<Documents.Attachment> files;
        int file,chunk;
        boolean attempted,filled,started;
        final Runnable deadline=()->end(attempted?"uncertain":"timeout");
        Delivery(String key,String batch,String text,List<Documents.Attachment> files,String ticket){
            this.ticket=ticket;
            this.key=key; this.batch=batch; this.text=text;this.files=files;
            view=sessions.get(key);
        }
        boolean active(){return !stopped && deliveries.get(key)==this;}
        void start(){
            started=true;
            main.postDelayed(deadline,120000);
            prepare();
        }
        void prepare(){
            if(!active())return;
            if(view.getUrl()==null||"about:blank".equals(view.getUrl())){main.postDelayed(this::prepare,900);return;}
            if(!trusted(view)){end("blocked");return;}
            run("prepare",json("ticket",ticket,"batch",batch),status->{
                if(status.equals("ok")) next();
                else if(status.equals("wait")||status.equals("missing")){
                    if(status.equals("missing"))install(view);
                    main.postDelayed(this::prepare,1000);
                } else end(status);
            });
        }
        void run(String op,JSONObject data,Consumer<String> respond){
            if(!active())return;
            if(view!=sessions.get(key)){end("lost");return;}
            try{data.put("op",op).put("id",id);}catch(JSONException ex){end("invalid");return;}
            call(view,data,value->{if(active())respond.accept(value instanceof String?(String)value:"invalid");});
        }
        void next(){
            if(file==files.size()){
                filled=true;
                run("fill",json("text",text),status->{
                    if(status.equals("ok"))main.postDelayed(this::send,500);
                    else end(status);
                });
                return;
            }
            Documents.Attachment doc=files.get(file);
            boolean last=chunk+1==doc.chunks.size();
            JSONObject data=json("bytes",doc.chunks.get(chunk),"name",last?doc.name:"","mime",doc.type);
            run("chunk",data,status->{
                if(!status.equals("ok")){end(status);return;}
                if(last){file++;chunk=0;}else chunk++;
                next();
            });
        }
        void send(){
            // If navigation or a timeout interrupts evaluateJavascript while a
            // click may be in flight, this account must not enter a retry.
            attempted=true;
            run("send",json(),status->{
                if("wait".equals(status)||"draft".equals(status)||"approval".equals(status)
                    ||"attachment".equals(status)||"leftover".equals(status)||"blocked".equals(status)
                    ||"changed".equals(status)||"lost".equals(status))attempted=false;
                if(status.equals("wait"))main.postDelayed(this::send,650);
                else if(status.equals("clicked")) {
                    attempted=true;
                    main.postDelayed(()->verify(14),800);
                }else end(status);
            });
        }
        void verify(int attempts){
            run("verify",json(),status->{
                if(status.equals("confirmed"))end(status);
                else if(attempts>0 && status.equals("wait"))
                    main.postDelayed(()->verify(attempts-1),650);
                else end("uncertain");
            });
        }
        void end(String status){
            if(!active())return;
            deliveries.remove(key);
            main.removeCallbacks(deadline);
            if(sessions.get(key)==view&&trusted(view))
                call(view,json("op","clear","id",id,"force","busy".equals(status)),r->{});
            if(attempted&&!status.equals("confirmed"))status="uncertain";
            else if(!attempted&&filled&&!"approval".equals(status)&&!"attachment".equals(status))status="leftover";
            report(key,batch,status);
            if(!paused)main.post(Muse.this::pump);
        }
    }
}
