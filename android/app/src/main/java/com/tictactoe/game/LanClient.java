package com.tictactoe.game;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

final class LanClient {
    static final long LAN_IDLE_MS=20000;
    static final class NetworkFailure extends Exception { NetworkFailure(String message){super(message);} }
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int[][] LINES={{0,1,2},{3,4,5},{6,7,8},{0,3,6},{1,4,7},{2,5,8},{0,4,8},{2,4,6}};
    private volatile ServerSocket listener;
    private final ExecutorService workers=Executors.newFixedThreadPool(8);
    private final Set<Socket> sockets=Collections.synchronizedSet(new HashSet<>());
    private Room localRoom; private Peer peer; private String guestToken; private long lastPeer;
    private final Set<ServerSocket> retired = new HashSet<>();
    private final ScheduledExecutorService retirement=Executors.newSingleThreadScheduledExecutor();
    private JSONArray codes=new JSONArray();
    static String hex(int n){byte[] bytes=new byte[n];RANDOM.nextBytes(bytes);StringBuilder s=new StringBuilder();for(byte b:bytes)s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();}
    static boolean privateIP(String ip){
        if(ip==null||!ip.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))return false;
        String[] p=ip.split("\\.");int[] a=new int[4];for(int i=0;i<4;i++){a[i]=Integer.parseInt(p[i]);if(a[i]>255||!p[i].equals(String.valueOf(a[i])))return false;}
        return a[0]==10||(a[0]==172&&a[1]>=16&&a[1]<=31)||(a[0]==192&&a[1]==168)||(a[0]==169&&a[1]==254);
    }
    static List<String> addresses() throws SocketException {
        LinkedHashSet<String> out=new LinkedHashSet<>();Enumeration<NetworkInterface> all=NetworkInterface.getNetworkInterfaces();
        if(all!=null)while(all.hasMoreElements()){NetworkInterface ni=all.nextElement();if(!ni.isUp()||ni.isLoopback())continue;Enumeration<InetAddress> a=ni.getInetAddresses();while(a.hasMoreElements()){String ip=a.nextElement().getHostAddress();if(privateIP(ip))out.add(ip);}}
        return new ArrayList<>(out);
    }
    static final class Peer {final String ip,secret;final int port;Peer(String i,int p,String s){ip=i;port=p;secret=s;}}
    static Peer parse(String code)throws Exception{
        Matcher m=Pattern.compile("^([0-9.]+):([0-9]{1,5})/([A-Fa-f0-9]{10})$").matcher(code.trim());
        if(!m.matches()||!privateIP(m.group(1)))throw new Exception("Введи полный код с локальным адресом, портом и кодом после /");
        int port=Integer.parseInt(m.group(2));if(port<1024||port>65535)throw new Exception("Недопустимый порт");
        return new Peer(m.group(1),port,m.group(3).toUpperCase(Locale.ROOT));
    }
    static long androidFreeTime(){return System.nanoTime()/1000000L;}
    static final class Room {
        final String secret=hex(5).toUpperCase(Locale.ROOT),x=hex(16);String o=null,turn="X",winner=null;String[] board={"","","","","","","","",""};int xs=0,os=0,ds=0;
        final java.util.function.LongSupplier clock; long lastX,lastO; boolean closed=false; String reason="";
        Room(){this(()->androidFreeTime());}
        Room(java.util.function.LongSupplier clock){this.clock=clock;lastX=clock.getAsLong();}
        synchronized void close(String why){if(!closed){closed=true;reason=why;}}
        JSONObject closedState() throws Exception {return new JSONObject().put("closed",true).put("reason",reason).put("ready",false);}
        synchronized JSONObject apply(JSONObject q)throws Exception{
            String t=q.optString("token"),action=q.optString("action");
            if(!secret.equals(q.optString("secret"))||!t.matches("[a-f0-9]{32}"))throw new Exception("Комната или код недействительны");
            long now=clock.getAsLong();
            if(!closed&&(now-lastX>=LAN_IDLE_MS||(o!=null&&now-lastO>=LAN_IDLE_MS)))close("timeout");
            if(closed){if(x.equals(t)||t.equals(o))return closedState();throw new Exception("Комната закрыта");}
            if(action.equals("join")&&o==null&&!x.equals(t)){o=t;lastO=now;}
            String mark=x.equals(t)?"X":t.equals(o)?"O":null;if(mark==null)throw new Exception("Комната занята или закрыта");
            if(mark.equals("X"))lastX=now;else lastO=now;
            if(action.equals("move")){
                Object v=q.opt("index");int i=q.optInt("index",-1);if(!(v instanceof Number)||((Number)v).doubleValue()!=i||i<0||i>8||o==null||winner!=null||!turn.equals(mark)||!board[i].isEmpty())throw new Exception("Недопустимый ход");
                board[i]=mark;for(int[] line:LINES)if(mark.equals(board[line[0]])&&mark.equals(board[line[1]])&&mark.equals(board[line[2]])){winner=mark;break;}
                if(winner==null){boolean full=true;for(String b:board)if(b.isEmpty())full=false;if(full)winner="draw";}
                if(winner!=null){if(winner.equals("X"))xs++;else if(winner.equals("O"))os++;else ds++;}else turn=mark.equals("X")?"O":"X";
            }else if(action.equals("reset")){
                if(winner==null)throw new Exception("Сначала завершите партию");Arrays.fill(board,"");turn="X";winner=null;
            }else if(action.equals("leave")){
                close("leave");return closedState();
            }else if(!action.equals("join")&&!action.equals("state"))throw new Exception("Неизвестное действие");
            JSONArray b=new JSONArray();for(String s:board)b.put(s);
            return new JSONObject().put("board",b).put("mark",mark).put("turn",turn).put("winner",winner==null?JSONObject.NULL:winner).put("ready",o!=null).put("score",new JSONObject().put("X",xs).put("O",os).put("draw",ds));
        }
    }
    static String readLine(InputStream in,int limit)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();int b;while((b=in.read())!=-1&&b!='\n'){if(out.size()>=limit)throw new IOException("Слишком длинный запрос");out.write(b);}if(b==-1)throw new EOFException("Связь прервана");return out.toString(StandardCharsets.UTF_8.name());
    }
    static void write(Socket s,JSONObject q)throws IOException{OutputStream out=s.getOutputStream();out.write((q.toString()+"\n").getBytes(StandardCharsets.UTF_8));out.flush();}
    static JSONObject request(Peer p,JSONObject q)throws Exception{
        try(Socket s=new Socket()){s.connect(new InetSocketAddress(p.ip,p.port),3500);s.setSoTimeout(3500);write(s,q);JSONObject r=new JSONObject(readLine(s.getInputStream(),8192));if(r.has("error"))throw new Exception(r.getString("error"));return r;}
        catch(IOException e){throw new NetworkFailure("Хост не отвечает. Проверь Wi-Fi и открыта ли игра.");}
    }
    static JSONObject requestData(JSONObject q,String secret,String token)throws Exception{return new JSONObject(q.toString()).put("secret",secret).put("token",token);}
    private void accept(ServerSocket socket,Room room){
        while(!socket.isClosed())try{
            Socket s=socket.accept();if(!privateIP(s.getInetAddress().getHostAddress())||sockets.size()>=16){s.close();continue;}
            sockets.add(s);workers.execute(()->{try(Socket c=s){c.setSoTimeout(4000);JSONObject out;try{out=room.apply(new JSONObject(readLine(c.getInputStream(),4096)));}catch(Exception e){out=new JSONObject().put("error",e.getMessage()==null?"Некорректный запрос":e.getMessage());}write(c,out);}catch(Exception ignored){}finally{sockets.remove(s);}});
        }catch(IOException e){break;}catch(RejectedExecutionException e){break;}
    }
    private JSONObject withCodes(JSONObject v)throws Exception{return v.put("codes",codes);}
    synchronized JSONObject act(JSONObject q)throws Exception{
        String a=q.optString("action");
        if(a.equals("leave")){leave(true);return new JSONObject().put("left",true);}
        if(a.equals("host")){
            leave();List<String> ips=addresses();if(ips.isEmpty())throw new Exception("Подключись к локальной сети Wi-Fi");
            Room room=new Room();ServerSocket s=new ServerSocket();s.bind(new InetSocketAddress("0.0.0.0",0),16);listener=s;localRoom=room;for(String ip:ips)codes.put(ip+":"+s.getLocalPort()+"/"+room.secret);
            Thread t=new Thread(()->accept(s,room),"ttt-lan-listener");t.setDaemon(true);t.start();return withCodes(room.apply(requestData(new JSONObject().put("action","state"),room.secret,room.x)));
        }
        if(a.equals("join")){String code=q.optString("code");Peer p=parse(code);leave();String id=hex(16);JSONObject v=request(p,requestData(new JSONObject().put("action","join"),p.secret,id));if(v.optBoolean("closed"))throw new Exception("Комната закрыта");peer=p;guestToken=id;lastPeer=androidFreeTime();codes.put(code.trim());return withCodes(v);}
        if(!a.equals("state")&&!a.equals("move")&&!a.equals("reset"))throw new Exception("Неизвестное действие");
        if(localRoom!=null){JSONObject v=localRoom.apply(requestData(q,localRoom.secret,localRoom.x));if(v.optBoolean("closed")){leave(true);return v;}return withCodes(v);}
        if(peer!=null){
            try{JSONObject v=request(peer,requestData(q,peer.secret,guestToken));lastPeer=androidFreeTime();if(v.optBoolean("closed")){peer=null;leave(false);return v;}return withCodes(v);}
            catch(Exception e){if("Комната закрыта".equals(e.getMessage())||(e instanceof NetworkFailure&&androidFreeTime()-lastPeer>=LAN_IDLE_MS)){peer=null;leave(false);return new JSONObject().put("closed",true).put("reason","timeout");}throw e;}
        }
        return new JSONObject().put("idle",true);
    }
    synchronized void leave(){leave(false);}
    synchronized void leave(boolean linger){
        if(peer!=null)try{request(peer,new JSONObject().put("action","leave").put("secret",peer.secret).put("token",guestToken));}catch(Exception ignored){}
        if(localRoom!=null)localRoom.close("leave");
        peer=null;guestToken=null;localRoom=null;codes=new JSONArray();lastPeer=0;
        ServerSocket old=listener;listener=null;
        if(old!=null){
            if(linger){retired.add(old);retirement.schedule(()->{try{old.close();}catch(IOException ignored){}synchronized(this){retired.remove(old);}},5,TimeUnit.SECONDS);}
            else try{old.close();}catch(IOException ignored){}
        }
    }
    synchronized void close(){leave(false);for(ServerSocket s:retired)try{s.close();}catch(IOException ignored){}retired.clear();retirement.shutdownNow();synchronized(sockets){for(Socket s:sockets)try{s.close();}catch(Exception ignored){}sockets.clear();}workers.shutdownNow();}
}
