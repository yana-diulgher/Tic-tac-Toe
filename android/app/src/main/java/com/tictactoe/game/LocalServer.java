package com.tictactoe.game;

import android.content.Context;
import android.content.res.AssetManager;
import fi.iki.elonen.NanoHTTPD;
import org.json.JSONObject;
import java.io.*;
import java.net.URI;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.*;

final class LocalServer extends NanoHTTPD {
    static final String LOCAL="http://127.0.0.1:43808";
    private final AssetManager assets;
    private final LanClient lan=new LanClient();private final boolean allowTest;
    private volatile String serverUrl="";
    LocalServer(Context ctx,boolean debug)throws IOException{
        super("127.0.0.1",43808);assets=ctx.getAssets();allowTest=debug;
        try{String fallback="";try(InputStream i=assets.open("release-config.json")){fallback=new JSONObject(read(i,4096)).optString("serverUrl");}serverUrl=validate(fallback);}catch(Exception ignored){}
    }
    String getServerUrl(){return serverUrl;}
    String validate(String s)throws Exception{
        s=s.trim();if(s.isEmpty())return "";URI u;
        try{u=new URI(s);}catch(Exception e){throw new Exception("Введи полный адрес, начиная с https://");}
        String host=u.getHost();String scheme=u.getScheme();int port=u.getPort();
        if(host==null||u.getUserInfo()!=null||u.getQuery()!=null||u.getFragment()!=null||port>65535||port==0||!(u.getPath().isEmpty()||u.getPath().equals("/"))||host.equals("appassets.androidplatform.net"))throw new Exception("Нужен только адрес сервера без пути, логина или пароля");
        scheme=scheme==null?"":scheme.toLowerCase(Locale.ROOT);host=host.toLowerCase(Locale.ROOT);
        if(!scheme.equals("https")&&!(allowTest&&scheme.equals("http")&&LanClient.privateIP(host)))throw new Exception("Для общего сервера нужен HTTPS. HTTP — только тестовый частный IP.");
        if((port==443&&scheme.equals("https"))||(port==80&&scheme.equals("http")))port=-1;
        return scheme+"://"+host+(port<0?"":":"+port);
    }
    static String read(InputStream i,int max)throws IOException{ByteArrayOutputStream b=new ByteArrayOutputStream();byte[] buf=new byte[1024];int n;while((n=i.read(buf))!=-1){if(b.size()+n>max)throw new IOException("Слишком много данных");b.write(buf,0,n);}return b.toString(StandardCharsets.UTF_8.name());}
    static JSONObject error(String msg){try{return new JSONObject().put("error",msg==null?"Ошибка":msg);}catch(Exception e){return new JSONObject();}}
    Response decorate(Response r){r.addHeader("Cache-Control","no-store");r.addHeader("X-Frame-Options","DENY");r.addHeader("X-Content-Type-Options","nosniff");return r;}
    Response json(Response.Status status,JSONObject j){return decorate(newFixedLengthResponse(status,"application/json; charset=utf-8",j.toString()));}
    JSONObject config()throws Exception{return new JSONObject().put("serverUrl",serverUrl).put("allowTest",allowTest);}
    // No login data or cookies are sent by this probe. The OS verifies TLS.
    private synchronized boolean sharedServerOnline(){
        if(serverUrl.isEmpty())return false;
        HttpURLConnection c=null;
        try{
            c=(HttpURLConnection)new URL(serverUrl+"/api/health").openConnection();
            c.setConnectTimeout(3500);c.setReadTimeout(3500);
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);
            if(c.getResponseCode()!=200)return false;
            String type=c.getContentType();if(type==null||!type.contains("application/json"))return false;
            try(InputStream in=c.getInputStream()){JSONObject health=new JSONObject(read(in,4096));return "Tic-Tac-Toe".equals(health.optString("app"))&&health.optBoolean("ready",true);}
        }catch(Exception e){return false;}
        finally{if(c!=null)c.disconnect();}
    }
    @Override public Response serve(IHTTPSession s){
        try{
            if(!"127.0.0.1:43808".equals(s.getHeaders().get("host")))return json(Response.Status.FORBIDDEN,error("Недопустимый адрес"));
            String uri=s.getUri();
            if(s.getMethod()==Method.GET&&uri.equals("/native/status"))return json(Response.Status.OK,new JSONObject().put("online",sharedServerOnline()).put("serverUrl",serverUrl));
            if(s.getMethod()==Method.GET&&uri.equals("/native/config"))return json(Response.Status.OK,config());
            if(s.getMethod()==Method.POST&&uri.equals("/native/lan")){
                if(!LOCAL.equals(s.getHeaders().get("origin"))||!s.getHeaders().getOrDefault("content-type","").startsWith("application/json"))return json(Response.Status.FORBIDDEN,error("Недопустимый источник"));
                int len=Integer.parseInt(s.getHeaders().getOrDefault("content-length","0"));if(len<=0||len>4096)return json(Response.Status.BAD_REQUEST,error("Некорректные данные"));
                Map<String,String> body=new HashMap<>();s.parseBody(body);JSONObject q=new JSONObject(body.getOrDefault("postData","{}"));
                return json(Response.Status.OK,lan.act(q));
            }
            if(s.getMethod()!=Method.GET)return json(Response.Status.METHOD_NOT_ALLOWED,error("Недоступно"));
            String file;
            switch(uri){case "/":case "/profile":file="html/profile.html";break;case "/game":file="html/index.html";break;case "/lan":file="html/native-lan.html";break;default:if(uri.matches("/(css|js)/[A-Za-z0-9_-]+\\.(css|js)")||uri.matches("/icon-(192|512)\\.png")||uri.equals("/manifest.json"))file=uri.substring(1);else return json(Response.Status.NOT_FOUND,error("Недоступно"));}
            String type=file.endsWith(".html")?"text/html; charset=utf-8":file.endsWith(".css")?"text/css; charset=utf-8":file.endsWith(".js")?"application/javascript; charset=utf-8":file.endsWith(".png")?"image/png":"application/json; charset=utf-8";
            try(InputStream in=assets.open(file)){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1)out.write(b,0,n);byte[] data=out.toByteArray();return decorate(newFixedLengthResponse(Response.Status.OK,type,new ByteArrayInputStream(data),data.length));}
            catch(IOException e){return json(Response.Status.NOT_FOUND,error("Файл не найден"));}
        }catch(Exception e){return json(Response.Status.BAD_REQUEST,error(e.getMessage()));}
    }
    void closeClient(){lan.close();stop();}
}
