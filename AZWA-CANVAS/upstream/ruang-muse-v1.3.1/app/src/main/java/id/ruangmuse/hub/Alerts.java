package id.ruangmuse.hub;

import android.Manifest;
import android.app.*;
import android.os.Build;
import android.content.*;
import android.content.pm.PackageManager;
import android.provider.Settings;
import java.util.concurrent.atomic.AtomicInteger;

final class Alerts {
    static final int REQUEST=713;
    static final String OPEN="id.ruangmuse.hub.APPROVALS";
    static final String LOG="id.ruangmuse.hub.TASKS";
    private static final String FINISHED="completed";
    private static final String CHANNEL="approvals";
    private static final String DOWNLOADS="downloads";
    private static final String DOWNLOAD_PROGRESS="download_progress";
    private final MainActivity activity;
    private final NotificationManager manager;
    private final AtomicInteger downloadSeq=new AtomicInteger(1000);
    private int count;
    private boolean enabled;
    private String signature="";
    Alerts(MainActivity activity){
        this.activity=activity;
        manager=activity.getSystemService(NotificationManager.class);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"Persetujuan Muse",NotificationManager.IMPORTANCE_DEFAULT);
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
        manager.createNotificationChannel(new NotificationChannel(FINISHED,"Tugas selesai",NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(DOWNLOADS,"Unduhan selesai",NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(DOWNLOAD_PROGRESS,"Progres unduhan",NotificationManager.IMPORTANCE_LOW));
        manager.cancel(41);
        enabled=allowed();
    }
    int nextDownloadId(){ return downloadSeq.incrementAndGet(); }
    boolean allowed(){
        return manager.areNotificationsEnabled() && manager.getNotificationChannel(CHANNEL).getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
    boolean completionAllowed(){
        return manager.areNotificationsEnabled() && manager.getNotificationChannel(FINISHED).getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
    void forget(String key){ manager.cancel(key,42); }
    void downloadProgress(int notifId,String filename,long downloaded,long total){
        if(filename==null || !manager.areNotificationsEnabled())return;
        NotificationChannel ch=manager.getNotificationChannel(DOWNLOAD_PROGRESS);
        if(ch==null || ch.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        Notification.Builder b=new Notification.Builder(activity,DOWNLOAD_PROGRESS)
            .setContentTitle("Mengunduh "+filename)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setSmallIcon(R.drawable.approval)
            .setOngoing(true)
            .setOnlyAlertOnce(true);
        if(total>0){
            int pct=(int)Math.min(100L,(downloaded*100L)/total);
            b.setProgress(100,pct,false).setContentText(pct+"%");
        }else{
            b.setProgress(0,0,true).setContentText("Mengunduh…");
        }
        try{manager.notify("dl-prog",notifId,b.build());}catch(SecurityException ignored){}
    }
    void cancelDownloadProgress(int notifId){
        try{manager.cancel("dl-prog",notifId);}catch(RuntimeException ignored){}
    }
    void downloadDone(int notifId,String filename){
        cancelDownloadProgress(notifId);
        downloaded(filename);
    }
    void downloaded(String filename){
        if(filename==null || !manager.areNotificationsEnabled())return;
        NotificationChannel ch=manager.getNotificationChannel(DOWNLOADS);
        if(ch==null || ch.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        Intent i=new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
        PendingIntent tap=PendingIntent.getActivity(activity,3,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n=new Notification.Builder(activity,DOWNLOADS)
            .setContentTitle("Unduhan selesai")
            .setContentText(filename)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setSmallIcon(R.drawable.approval)
            .setContentIntent(tap).setAutoCancel(true).build();
        try{manager.notify("dl:"+filename,43,n);}catch(SecurityException ignored){}
    }
    void completed(String key,String name){
        if(!completionAllowed()||name==null)return;
        Intent i=new Intent(activity,MainActivity.class).setAction(LOG)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap=PendingIntent.getActivity(activity,2,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n=new Notification.Builder(activity,FINISHED)
            .setContentTitle(name+" · Tugas selesai")
            .setContentText("Ketuk untuk melihat Log Harian.")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setSmallIcon(R.drawable.approval)
            .setContentIntent(tap).setAutoCancel(true).build();
        try{manager.notify(key,42,n);}catch(SecurityException ignored){}
    }
    void request(){
        if(Build.VERSION.SDK_INT>=33&&activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED
            &&!activity.getPreferences(0).getBoolean("asked",false)){
            activity.getPreferences(0).edit().putBoolean("asked",true).apply();
            activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQUEST);
        }else{
            Intent settings=new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE,activity.getPackageName());
            try{activity.startActivity(settings);}catch(ActivityNotFoundException e){activity.toast("Buka izin notifikasi di pengaturan Android.");}
        }
    }
    void refresh(){
        boolean current=allowed();
        if(count>0 && current && !enabled)show();
        enabled=current;
        activity.event(Muse.json("kind","permission","enabled",current,"completion",completionAllowed()));
    }
    void update(int n,String ids){
        if(ids.equals(signature)&&count==n)return;
        count=n;signature=ids;
        if(n==0)manager.cancel(41);
        else if(allowed())show();
    }
    private void show(){
        Intent i=new Intent(activity,MainActivity.class).setAction(OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap=PendingIntent.getActivity(activity,1,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n=new Notification.Builder(activity,CHANNEL)
            .setContentTitle("Persetujuan Muse")
            .setContentText(count+" permintaan menunggu tinjauan")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setSmallIcon(R.drawable.approval)
            .setNumber(count).setContentIntent(tap).setAutoCancel(true).setOnlyAlertOnce(true).build();
        try{manager.notify(41,n);}catch(SecurityException ignored){}
    }
}
