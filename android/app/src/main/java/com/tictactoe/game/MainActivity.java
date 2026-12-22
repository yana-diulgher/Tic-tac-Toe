package com.tictactoe.game;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.net.URI;

public final class MainActivity extends Activity {
    private WebView view; private LocalServer local; private boolean remoteMode=false,closing=false;
    private ValueCallback<Uri[]> chooser;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final Runnable loadTimeout=()->{if(remoteMode&&!closing){view.stopLoading();failed();}};
    private void cancelTimeout(){handler.removeCallbacks(loadTimeout);}
    private void armTimeout(){cancelTimeout();handler.postDelayed(loadTimeout,6500);}
    static final int PICK_FILE=101;
    private String origin(String url){try{URI u=new URI(url);String s=u.getScheme(),h=u.getHost();int p=u.getPort();if(h==null||s==null||u.getUserInfo()!=null)return "";s=s.toLowerCase(java.util.Locale.ROOT);h=h.toLowerCase(java.util.Locale.ROOT);if((s.equals("https")&&p==443)||(s.equals("http")&&p==80))p=-1;return s+"://"+h+(p<0?"":":"+p);}catch(Exception e){return "";}}
    private String path(String url){try{return new URI(url).getPath();}catch(Exception e){return "";}}
    private void home(boolean settings){cancelTimeout();remoteMode=false;view.loadUrl(LocalServer.LOCAL+"/profile"+(settings?"?connect=1":""));}
    private void online(){if(local.getServerUrl().isEmpty())home(true);else {remoteMode=true;armTimeout();view.loadUrl(local.getServerUrl()+"/profile");}}
    private void failed(){if(closing||!remoteMode)return;home(false);Toast.makeText(this,"Сервер недоступен. Офлайн и LAN работают.",Toast.LENGTH_LONG).show();}
    private boolean route(String url){
        String o=origin(url),p=path(url);
        if(o.equals(LocalServer.LOCAL)){
            if(remoteMode&&(p.equals("/profile")||p.equals("/"))&&origin(view.getUrl()==null?"":view.getUrl()).equals(LocalServer.LOCAL)){online();return true;}
            return false;
        }
        if(o.equals(local.getServerUrl())&&!o.isEmpty()){
            remoteMode=true;
            if(p.equals("/game")||p.equals("/lan")){cancelTimeout();String query=Uri.parse(url).getEncodedQuery();view.loadUrl(LocalServer.LOCAL+p+(query==null?"":"?"+query));return true;}
            return false;
        }
        return true;
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        try{local=new LocalServer(this,BuildConfig.DEBUG);local.start(5000,true);}
        catch(Exception e){new AlertDialog.Builder(this).setTitle("Ошибка запуска").setMessage("Не удалось запустить локальный модуль: "+e.getMessage()).setPositiveButton("Закрыть",(d,w)->finish()).setCancelable(false).show();return;}
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.rgb(197,210,223));view=new WebView(this);root.addView(view,new FrameLayout.LayoutParams(-1,-1));setContentView(root);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);root.setOnApplyWindowInsetsListener((v,ins)->{android.graphics.Insets bars=ins.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());android.graphics.Insets ime=ins.getInsets(WindowInsets.Type.ime());v.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));return WindowInsets.CONSUMED;});root.requestApplyInsets();
        }else{getWindow().setStatusBarColor(Color.rgb(197,210,223));getWindow().setNavigationBarColor(Color.rgb(197,210,223));getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);}
        WebSettings settings=view.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setSupportMultipleWindows(false);settings.setUserAgentString(settings.getUserAgentString()+" TicTacToeClient/1.1");
        if(BuildConfig.DEBUG)WebView.setWebContentsDebuggingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(view,false);
        view.setWebViewClient(new WebViewClient(){
            @Override public void onPageStarted(WebView w,String url,android.graphics.Bitmap icon){if(origin(url).equals(LocalServer.LOCAL))cancelTimeout();else if(origin(url).equals(local.getServerUrl()))armTimeout();}
            @Override public void onPageFinished(WebView w,String url){cancelTimeout();}
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return r.isForMainFrame()&&route(r.getUrl().toString());}
            @Override public void onReceivedError(WebView w,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame()&&!origin(r.getUrl().toString()).equals(LocalServer.LOCAL))failed();}
            @Override public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse response){if(r.isForMainFrame()&&response.getStatusCode()>=500&&!origin(r.getUrl().toString()).equals(LocalServer.LOCAL))failed();}
            @Override public void onReceivedSslError(WebView w,SslErrorHandler h,SslError e){h.cancel();if(origin(e.getUrl()).equals(local.getServerUrl()))failed();}
        });
        view.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);chooser=callback;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/*");
                try{startActivityForResult(i,PICK_FILE);}catch(Exception e){chooser.onReceiveValue(null);chooser=null;return false;}return true;
            }
        });
        home(false);if(!local.getServerUrl().isEmpty())online();
    }
    @Override protected void onActivityResult(int req,int result,Intent data){super.onActivityResult(req,result,data);if(req==PICK_FILE&&chooser!=null){Uri u=result==RESULT_OK&&data!=null?data.getData():null;chooser.onReceiveValue(u==null?null:new Uri[]{u});chooser=null;}}
    @Override public void onBackPressed(){
        if(view==null){super.onBackPressed();return;}String url=view.getUrl();if(url==null){home(false);return;}
        if(origin(url).equals(LocalServer.LOCAL)){
            if(path(url).equals("/profile")||path(url).equals("/")){new AlertDialog.Builder(this).setTitle("Закрыть игру?").setMessage("Если ты хост LAN, комната закроется.").setNegativeButton("Отмена",null).setPositiveButton("Выйти",(d,w)->finish()).show();}
            else if(remoteMode)online();else home(false);
        }else if(path(url).equals("/profile")||path(url).equals("/"))home(false);
        else if(view.canGoBack())view.goBack();else online();
    }
    @Override protected void onPause(){super.onPause();CookieManager.getInstance().flush();}
    @Override protected void onDestroy(){closing=true;cancelTimeout();if(chooser!=null){chooser.onReceiveValue(null);chooser=null;}if(view!=null){view.stopLoading();view.destroy();}if(local!=null){LocalServer old=local;old.stop();new Thread(old::closeClient,"ttt-cleanup").start();}super.onDestroy();}
}
