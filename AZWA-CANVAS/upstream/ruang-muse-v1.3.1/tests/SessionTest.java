package id.ruangmuse.hub.test;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.webkit.WebView;
import android.widget.ScrollView;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

// Run on an empty test device only. Never enters credentials or sends chat messages.
public class SessionTest extends Instrumentation {
    Activity activity;
    WebView dashboard;
    static final String APP = "id.ruangmuse.hub";
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    @Override public void onStart() {
        Bundle result=new Bundle();
        try {
            if (getTargetContext().getSharedPreferences("ruang",0).contains("config"))
                throw new AssertionError("Use a fresh emulator");
            activity=startActivitySync(new Intent().setClassName(APP,APP+".MainActivity")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            dashboard=webViews().get(0);
            waitFor("!!document.querySelector('.hero .primary')");
            step("dashboard ready");
            checkScreenPrivacy(true);
            js(dashboard,"go('settings'); document.querySelector('[data-act=screenshots]').click();true");
            checkScreenPrivacy(false);
            js(dashboard,"document.querySelector('[data-act=screenshots]').click();go('home');true");
            checkScreenPrivacy(true);
            step("screen privacy toggled");
            waitFor("Ruang.supported()");
            for(int i=1;i<=4;i++) {
                js(dashboard,"document.querySelector('.hero .primary').click();"+
                    "document.querySelector('#edit input[name=name]').value='Test "+i+"';"+
                    "document.querySelector('#edit button.primary').click();true");
                waitFor("state.accounts.length==="+i+" && state.accounts.every(a=>a.active)");
                step("profile "+i+" open");
                runOnMainSync(()->activity.onBackPressed());
                if(webViews().size()!=1)throw new AssertionError("dashboard");
            }
            js(dashboard,"go('monitor'); document.querySelector('[data-act=panels][data-id=\"4\"]').click();"+
                "document.querySelector('[data-act=start]').click();true");
            long end=System.currentTimeMillis()+60000;
            while(webViews().size()!=5 && System.currentTimeMillis()<end) SystemClock.sleep(500);
            List<WebView> windows=webViews();
            if(windows.size()!=5)throw new AssertionError("four panels expected");
            WebView a=windows.get(1),b=windows.get(2);
            waitForIdleSync();
            checkLayout(windows,false);
            tap("Beralih ke satu kolom");
            checkLayout(windows,true);
            tap("Beralih ke grid");
            checkLayout(windows,false);
            tap("Perbesar Test 2");
            if(webViews().size()!=2 || webViews().get(1)!=b)throw new AssertionError("expanded session");
            tap("Kembali");
            checkLayout(windows,false);
            step("four panels, column and full room preserve WebViews");
            waitFor("work.events.filter(x=>x.status==='session').length===4");
            waitFor("JSON.parse(Ruang.readActivity()).events.filter(x=>x.status==='session').length===4");
            waitFor("!state.autoApprove");
            step("sessions counted once and auto approval disabled");
            runOnMainSync(()->{
               for(WebView v:new WebView[]{a,b})
                   v.loadDataWithBaseURL("https://example.invalid/","<title>fixture</title>","text/html","utf-8",null);
            });
            for(WebView v:new WebView[]{a,b}){
                end=System.currentTimeMillis()+90000;
                while(!"true".equals(js(v,"document.title==='fixture'"))){
                    if(System.currentTimeMillis()>end)throw new AssertionError("test fixture");
                    SystemClock.sleep(400);
                }
                if(!"true".equals(js(v,"typeof Ruang==='undefined'")))throw new AssertionError("Bridge exposed");
            }
            if(!"true".equals(js(a,"localStorage.setItem('check','A'); localStorage.check==='A'")))
                throw new AssertionError("local storage unavailable");
            if(!"true".equals(js(b,"localStorage.getItem('check')===null")))
                throw new AssertionError("profiles not isolated");
            step("storage isolated, bridge isolated");
            runOnMainSync(()->activity.onBackPressed());
            js(dashboard,"go('home');document.querySelector('.card [data-act=toggle]').click();true");
            waitFor("!state.accounts[0].active && state.accounts[1].active");
            result.putString("result","PASS dashboard, profiles, grid, column, storage separation and sleep");
            finish(Activity.RESULT_OK,result);
        } catch(Throwable e) {
            result.putString("result","FAIL "+e);
            finish(Activity.RESULT_CANCELED,result);
        }
    }
    void tap(String description) {
        AtomicReference<Boolean> clicked = new AtomicReference<>(false);
        runOnMainSync(()->{
            ArrayList<View> hits=new ArrayList<>();
            activity.getWindow().getDecorView().findViewsWithText(
                hits,description,View.FIND_VIEWS_WITH_CONTENT_DESCRIPTION);
            for(View hit:hits) if(description.contentEquals(hit.getContentDescription())) {
                clicked.set(hit.performClick());
                break;
            }
        });
        if(!clicked.get()) throw new AssertionError("Missing action: "+description);
        waitForIdleSync();
    }
    void checkLayout(List<WebView> before,boolean column) {
        if (!webViews().equals(before)) throw new AssertionError("WebViews replaced or reordered");
        AtomicReference<String> error=new AtomicReference<>();
        runOnMainSync(()->{
            for(WebView v:before.subList(1,before.size())) {
                View page=(View)v.getParent();
                View panel=(View)page.getParent();
                boolean scroll=false;
                for (ViewParent p=panel.getParent();p!=null;p=p.getParent())
                    if (p instanceof ScrollView) scroll=true;
                if(scroll!=column || panel.getHeight()<=0 ||
                   v.getWidth()<Math.round(360*v.getResources().getDisplayMetrics().density) ||
                   Math.abs(panel.getWidth()-v.getWidth()*page.getScaleX())>1 ||
                   Math.abs(panel.getHeight()-v.getHeight()*page.getScaleY())>1)
                    error.set("Incorrect viewport in "+(column?"column":"grid"));
            }
        });
        if(error.get()!=null) throw new AssertionError(error.get());
    }
    void checkScreenPrivacy(boolean expectSecure) {
        AtomicReference<Boolean> secure = new AtomicReference<>();
        runOnMainSync(()->secure.set((activity.getWindow().getAttributes().flags
            & WindowManager.LayoutParams.FLAG_SECURE)!=0));
        if (secure.get()!=expectSecure ||
            getTargetContext().getSharedPreferences("ruang",0).getBoolean("allowScreenshots",false)==expectSecure)
            throw new AssertionError("Unexpected screenshot policy");
    }
    void step(String text) {
        Bundle data=new Bundle();
        data.putString("step",text);
        sendStatus(1,data);
    }
    void collect(View v,List<WebView> all) {
        if(v instanceof WebView){ all.add((WebView)v);return; }
        if(v instanceof ViewGroup g)for(int i=0;i<g.getChildCount();i++)collect(g.getChildAt(i),all);
    }
    List<WebView> webViews(){
        List<WebView> list=new ArrayList<>();
        runOnMainSync(()->collect(activity.getWindow().getDecorView(),list));
        return list;
    }
    void waitFor(String test) throws Exception {
        long end=System.currentTimeMillis()+120000;
        while(!"true".equals(js(dashboard,test))){
            if(System.currentTimeMillis()>end)
                throw new AssertionError(test+" "+js(dashboard,"document.body.innerText.slice(0,120)"));
            SystemClock.sleep(800);
        }
    }
    String js(WebView v,String code) throws Exception {
        AtomicReference<String> output=new AtomicReference<>();
        CountDownLatch latch=new CountDownLatch(1);
        runOnMainSync(()->v.evaluateJavascript(code,value->{output.set(value);latch.countDown();}));
        if(!latch.await(100,TimeUnit.SECONDS))throw new AssertionError("timeout: "+code);
        return output.get();
    }
}
