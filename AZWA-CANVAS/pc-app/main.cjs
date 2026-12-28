'use strict';
const {app,BrowserWindow,WebContentsView,ipcMain,session}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const COUNT=10, MUSE_URL='https://muse.ai/';
let win=null, active=null, bounds={x:250,y:160,width:900,height:600};
const views=new Map();
function defaults(){return {owner:'Admin',theme:'dark',accounts:Array.from({length:COUNT},(_,i)=>({name:'Account '+(i+1)}))};}
function clean(s){
 const d=defaults(),a=Array.isArray(s?.accounts)?s.accounts:[];
 return {owner:typeof s?.owner==='string'?(s.owner.trim().slice(0,40)||'Admin'):'Admin',theme:s?.theme==='light'?'light':'dark',
 accounts:d.accounts.map((v,i)=>({name:typeof a[i]?.name==='string'?(a[i].name.trim().slice(0,48)||v.name):v.name}))};
}
function settingsFile(){return path.join(app.getPath('userData'),'settings.json');}
function readSettings(){try{return clean(JSON.parse(fs.readFileSync(settingsFile(),'utf8')));}catch{return defaults();}}
function saveSettings(value){const data=clean(value),file=settingsFile(),tmp=file+'.tmp';fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(tmp,JSON.stringify(data,null,2),{encoding:'utf8',mode:0o600});fs.renameSync(tmp,file);return data;}
function status(index,state,detail=''){if(win&&!win.isDestroyed())win.webContents.send('muse:status',{index,state,detail});}
function httpsOnly(raw){try{return new URL(raw).protocol==='https:';}catch{return false;}}
function createView(index){
 if(views.has(index))return views.get(index);
 const partition='persist:azwa-muse-account-'+String(index+1).padStart(2,'0'),ses=session.fromPartition(partition);
 ses.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));ses.setPermissionCheckHandler(()=>false);
 const view=new WebContentsView({webPreferences:{partition,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,spellcheck:true}});
 view.setBackgroundColor('#ffffff');view.setBounds(bounds);view.setVisible(false);
 const wc=view.webContents;
 wc.setWindowOpenHandler(({url})=>httpsOnly(url)?{action:'allow',overrideBrowserWindowOptions:{width:980,height:760,autoHideMenuBar:true,webPreferences:{partition,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false}}}:{action:'deny'});
 wc.on('will-navigate',(e,url)=>{if(!httpsOnly(url))e.preventDefault();});
 wc.on('did-start-loading',()=>status(index,'loading','Memuat Muse…'));
 wc.on('did-finish-load',()=>status(index,'loaded','Halaman selesai dimuat. Status login belum diverifikasi.'));
 wc.on('did-fail-load',(_e,code,desc,_url,mainFrame)=>{if(mainFrame&&code!==-3)status(index,'error',desc+' ('+code+')');});
 wc.on('render-process-gone',()=>status(index,'error','Proses halaman berhenti. Coba muat ulang.'));
 views.set(index,view);win.contentView.addChildView(view);wc.loadURL(MUSE_URL).catch(err=>status(index,'error',err.message));return view;
}
function hideViews(){for(const v of views.values())v.setVisible(false);active=null;}
function createWindow(){
 win=new BrowserWindow({width:1480,height:920,minWidth:1040,minHeight:700,title:'AZWA CANVAS',autoHideMenuBar:true,backgroundColor:'#0c0a14',
 webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
 win.webContents.on('will-navigate',(e,url)=>{if(!url.startsWith('file://'))e.preventDefault();});win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.loadFile(path.join(__dirname,'renderer','index.html'));
 win.on('resize',()=>{if(active!==null)views.get(active)?.setBounds(bounds);});
 win.on('closed',()=>{for(const v of views.values())if(!v.webContents.isDestroyed())v.webContents.close();views.clear();win=null;});
}
ipcMain.handle('settings:get',()=>readSettings());ipcMain.handle('settings:save',(_e,value)=>saveSettings(value));
ipcMain.handle('muse:open-account',(e,index)=>{
 if(!win||e.sender!==win.webContents)throw new Error('Permintaan tidak sah.');
 if(!Number.isInteger(index)||index<0||index>=COUNT)throw new Error('Akun tidak valid.');
 hideViews();const view=createView(index);view.setBounds(bounds);view.setVisible(true);active=index;status(index,'opening','Workspace Muse dibuka dengan profil sesi terpisah.');
 return {index,partition:'account-'+String(index+1).padStart(2,'0')};
});
ipcMain.handle('muse:hide',e=>{if(!win||e.sender!==win.webContents)return false;hideViews();return true;});
ipcMain.on('muse:set-bounds',(e,r)=>{
 if(!win||e.sender!==win.webContents||active===null||!r)return;
 const v=['x','y','width','height'].map(k=>Number(r[k]));if(!v.every(Number.isFinite))return;
 const [x,y,w,h]=v,size=win.getContentBounds();if(w<160||h<120||x<0||y<0||x>size.width||y>size.height)return;
 bounds={x:Math.round(x),y:Math.round(y),width:Math.max(1,Math.round(Math.min(w,size.width-x))),height:Math.max(1,Math.round(Math.min(h,size.height-y)))};views.get(active)?.setBounds(bounds);
});
for(const [channel,fn] of [['muse:back',wc=>{if(wc.canGoBack())wc.goBack();}],['muse:forward',wc=>{if(wc.canGoForward())wc.goForward();}],['muse:reload',wc=>wc.reload()]])ipcMain.handle(channel,e=>{if(!win||e.sender!==win.webContents||active===null)return false;const wc=views.get(active)?.webContents;if(!wc)return false;fn(wc);return true;});
app.whenReady().then(()=>{app.setAppUserModelId('id.azwacanvas.pc');app.setName('AZWA CANVAS');createWindow();app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();});});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
