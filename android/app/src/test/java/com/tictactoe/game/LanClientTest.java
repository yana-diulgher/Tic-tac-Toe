package com.tictactoe.game;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;
public class LanClientTest {
    private final String o="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",other="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    JSONObject call(LanClient.Room room,String token,String action,int i)throws Exception{return room.apply(new JSONObject().put("secret",room.secret).put("token",token).put("action",action).put("index",i));}
    @Test public void roomRulesAndScore() throws Exception {
        LanClient.Room r=new LanClient.Room();assertFalse(call(r,r.x,"state",-1).getBoolean("ready"));assertThrows(Exception.class,()->call(r,r.x,"move",0));
        assertEquals("O",call(r,o,"join",-1).getString("mark"));assertThrows(Exception.class,()->call(r,other,"join",-1));assertThrows(Exception.class,()->call(r,o,"move",4));
        call(r,r.x,"move",0);call(r,o,"move",3);call(r,r.x,"move",1);call(r,o,"move",4);call(r,r.x,"move",2);
        assertEquals("X",call(r,o,"state",-1).getString("winner"));assertEquals(1,call(r,r.x,"state",-1).getJSONObject("score").getInt("X"));
        assertThrows(Exception.class,()->call(r,r.x,"move",6));assertTrue(call(r,o,"reset",-1).isNull("winner"));assertEquals(1,call(r,r.x,"state",-1).getJSONObject("score").getInt("X"));call(r,o,"leave",-1);assertTrue(call(r,r.x,"state",-1).getBoolean("closed"));
    }
    @Test public void leaseAndClosure() throws Exception {
        java.util.concurrent.atomic.AtomicLong now=new java.util.concurrent.atomic.AtomicLong();
        LanClient.Room r=new LanClient.Room(now::get);call(r,o,"join",-1);
        now.set(10000);call(r,r.x,"state",-1);call(r,o,"state",-1);
        now.set(25000);assertFalse(call(r,r.x,"state",-1).optBoolean("closed"));
        now.set(31000);assertEquals("timeout",call(r,r.x,"state",-1).getString("reason"));
        assertThrows(Exception.class,()->call(r,other,"join",-1));
        LanClient.Room r2=new LanClient.Room();call(r2,o,"join",-1);call(r2,r2.x,"leave",-1);
        assertTrue(call(r2,o,"state",-1).getBoolean("closed"));
    }
    @Test public void drawAndCode() throws Exception {
        LanClient.Room r=new LanClient.Room();call(r,o,"join",-1);int[] moves={0,1,2,4,3,5,7,6,8};for(int j=0;j<moves.length;j++)call(r,j%2==0?r.x:o,"move",moves[j]);assertEquals("draw",call(r,o,"state",-1).getString("winner"));
        assertEquals("ABCDEF0123",LanClient.parse("192.168.1.7:43809/ABCDEF0123").secret);assertThrows(Exception.class,()->LanClient.parse("8.8.8.8:43809/ABCDEF0123"));
    }
}
