import importlib.util, sqlite3, sys, tempfile, types, time
from pathlib import Path

# Exercise the actual route function and SQLite statements, with a minimal Flask
# request/session substitute because Flask isn't installed in this environment.
class Request:
    method="GET"
    args={}
    data={}
    def get_json(self,silent=True): return self.data
request=Request()
session={}
class Blueprint:
    def __init__(self,*args): pass
    def route(self,*args,**kwargs):
        def register(fn): self.handler=fn; return fn
        return register
module=types.ModuleType("flask")
module.Blueprint=Blueprint; module.request=request; module.session=session
module.jsonify=lambda **kwargs:kwargs
sys.modules["flask"]=module
sys.path.insert(0, str(Path(__file__).parent/"../back-end"))
spec=importlib.util.spec_from_file_location("online",Path(__file__).parent/"../back-end/online.py")
online=importlib.util.module_from_spec(spec); spec.loader.exec_module(online)
with tempfile.TemporaryDirectory() as temp:
    path=Path(temp)/"test.sqlite"
    def connect():
        db=sqlite3.connect(path)
        db.row_factory=sqlite3.Row
        return db
    with connect() as db:
        db.executescript("""
        CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, rating INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        INSERT INTO users(id,username) VALUES(1,'Alice'),(2,'Bob'),(3,'Carol');
        CREATE TABLE chat(id INTEGER PRIMARY KEY,sender INTEGER,recipient INTEGER,room TEXT,body TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
        INSERT INTO chat(sender,recipient,body) VALUES(1,2,'old message');
        """)
    with connect() as db:
        online.create_schema(db)
    online.install(types.SimpleNamespace(register_blueprint=lambda bp:None),connect)
    def call(user,action,data=None,post=False,status=200):
        session.clear()
        if user: session["user_id"]=user
        request.method="POST" if post else "GET"
        request.data=request.args=data or {}
        result=online.bp.handler(action)
        if isinstance(result,tuple):
            payload,actual=result
        else: payload,actual=result,200
        assert status==actual, (user,action,status,actual,payload)
        return payload
    def unread(u): return call(u,"unread")["count"]
    assert unread(2)==0 # existing message isn't falsely counted as new
    assert call(2,"profile",{"user":1})["relationship"]=="none"
    assert not call(2,"profile",{"user":1})["profile"]["online"]
    call(1,"presence",post=True)
    assert call(2,"profile",{"user":1})["profile"]["online"]
    qa,qb,qc = (online.hub.subscribe(i) for i in (1,2,3))
    call(1,"send",{"user":2,"body":"first\nsecond"},True)
    assert qa.get_nowait() and qb.get_nowait() and qc.empty()
    call(1,"send",{"user":2,"body":"more"},True)
    call(3,"send",{"user":2,"body":"hello"},True)
    assert unread(2)==3 and unread(1)==0 and unread(3)==0
    contacts=call(2,"conversations")["contacts"]
    assert {(c["id"],c["unread"]) for c in contacts}=={(1,2),(3,1)}, contacts
    assert all(c["image"] is None for c in contacts)
    # Simulate profile upload through the existing endpoint. The payload has
    # JPEG markers for the endpoint's validation; no actual image rendering.
    import base64
    picture="data:image/jpeg;base64,"+base64.b64encode(b"\xff\xd8\xff\x00\xff\xd9").decode()
    call(1,"avatar",{"image":picture},True)
    people={c["id"]:c for c in call(2,"conversations")["contacts"]}
    assert people[1]["image"]==picture and people[3]["image"] is None
    call(1,"avatar",{"image":""},True)
    assert next(c for c in call(2,"conversations")["contacts"] if c["id"]==1)["image"] is None
    print("PASS: chat contact avatar retrieval, missing and deleted avatar")
    j=call(2,"messages",{"user":1})
    assert len(j["messages"])==3 and j["online"] and j["messages"][1]["body"]=="first\nsecond"
    assert unread(2)==3 # GET doesn't mark read until client confirms rendering
    through=j["messages"][0]["id"]
    call(1,"send",{"user":2,"body":"arrived later"},True)
    call(2,"read",{"user":1,"through":through},True)
    assert unread(2)==2 # new one from Alice + Carol's independent message
    call(1,"read",{"user":2,"through":9999},True)
    assert unread(2)==2 # cannot clear another account's unread count
    call(2,"read",{"user":1,"through":9999},status=405)
    call(2,"read",{"user":1,"through":9999},True)
    assert unread(2)==1
    call(2,"read",{"user":3,"through":9999},True)
    assert unread(2)==0
    call(1,"send",{"user":3,"body":"   "},True,status=400)
    call(1,"send",{"user":1,"body":"self"},True,status=400)
    call(1,"send",{"user":42,"body":"absent"},True,status=400)
    call(None,"conversations",status=401)
    call(1,"friend",{"user":2},True)
    assert call(2,"profile",{"user":1})["relationship"]=="incoming"
    call(2,"accept",{"user":1},True)
    assert call(1,"profile",{"user":2})["relationship"]=="friends"
    call(1,"remove",{"user":2},True)
    assert call(2,"profile",{"user":1})["relationship"]=="none"
    call(2,"send",{"user":1,"body":"still available"},True)
    assert unread(1)==1
    with connect() as db:
        db.execute("UPDATE presence SET last_seen=? WHERE user_id=1",(int(time.time())-46,))
    assert not call(2,"messages",{"user":1})["online"]
    r=call(1,"create",{"ranked":False},True)["code"]
    call(2,"join",{"code":r},True)
    call(1,"send",{"room":r,"body":"room message"},True)
    assert unread(2)==0
    assert call(2,"messages",{"room":r})["messages"][0]["body"]=="room message"
    call(1,"leave",{"code":r},True)
    # Online room lifecycle and invitation regression checks.
    call(1,"friend",{"user":2},True)
    call(2,"accept",{"user":1},True)
    call(2,"avatar",{"image":picture},True)
    assert call(1,"friends")["friends"][0]["image"]==picture
    assert call(1,"users",{"q":"Bob"})["users"][0]["image"]==picture
    assert call(1,"users",{"q":"Carol"})["users"][0]["image"] is None
    call(2,"avatar",{"image":""},True)
    assert call(1,"friends")["friends"][0]["image"] is None
    print("PASS: friends and people search photo and fallback")
    r=call(1,"create",{"private":True,"ranked":True},True)["code"]
    call(1,"invite",{"user":2,"code":r},True)
    assert unread(2)==1
    notice=call(2,"notifications")["items"][0]
    assert notice["kind"]=="invite" and notice["room"]==r
    call(2,"join",{"code":r},True)
    call(2,"join",{"code":r},True)
    assert call(2,"room",{"code":r})["mark"]=="O"
    assert call(2,"room",{"code":r})["score"]=={"X":0,"O":0,"draw":0}
    assert {u["username"] for u in call(2,"room",{"code":r})["names"]}=={"Alice","Bob"}
    call(3,"join",{"code":r},True,status=400)
    call(1,"move",{"code":r,"index":0},True,status=400)
    call(1,"ready",{"code":r},True)
    call(2,"ready",{"code":r},True)
    call(2,"move",{"code":r,"index":0},True,status=400)
    for player,i in [(1,0),(2,3),(1,1),(2,4),(1,2)]:
        call(player,"move",{"code":r,"index":i},True)
    assert call(1,"room",{"code":r})["room"]["result"]=="X"
    assert call(1,"room",{"code":r})["score"]=={"X":1,"O":0,"draw":0}
    assert call(2,"room",{"code":r})["score"]=={"X":1,"O":0,"draw":0}
    assert call(1,"profile")["profile"]["rating"]==10
    assert call(2,"profile")["profile"]["rating"]==-5
    call(1,"move",{"code":r,"index":5},True,status=400)
    assert call(1,"profile")["profile"]["rating"]==10
    call(2,"rematch",{"code":r},True)
    assert not call(2,"room",{"code":r})["room"]["started"]
    assert call(2,"room",{"code":r})["score"]=={"X":1,"O":0,"draw":0}
    call(1,"ready",{"code":r},True)
    call(2,"ready",{"code":r},True)
    for player,i in [(1,0),(2,3),(1,1),(2,4),(1,8),(2,5)]:
        call(player,"move",{"code":r,"index":i},True)
    assert call(1,"room",{"code":r})["score"]=={"X":1,"O":1,"draw":0}
    call(1,"rematch",{"code":r},True)
    call(1,"ready",{"code":r},True)
    call(2,"ready",{"code":r},True)
    for player,i in [(1,0),(2,1),(1,2),(2,4),(1,3),(2,5),(1,7),(2,6),(1,8)]:
        call(player,"move",{"code":r,"index":i},True)
    assert call(2,"room",{"code":r})["score"]=={"X":1,"O":1,"draw":1}
    ax=call(1,"history")["history"]
    by=call(2,"history")["history"]
    assert [(m["result"],m["rating_delta"]) for m in ax]==[("draw",3),("O",-5),("X",10)]
    assert [(m["result"],m["rating_delta"]) for m in by]==[("draw",3),("O",10),("X",-5)]
    assert all(m["player_x"]=="Alice" and m["player_o"]=="Bob" for m in ax+by)
    assert call(3,"history")["history"]==[]
    # Persisted points, not inferred from the current scoring rules.
    with connect() as db:
        db.execute("UPDATE points SET delta=17 WHERE match_id=? AND user_id=1",(ax[-1]["id"],))
        db.execute("INSERT INTO matches(room,x,o,result,ranked) VALUES('TEST',1,2,'O',0)")
        db.execute("INSERT INTO matches(room,x,o,result,ranked) VALUES('OLD',1,2,'X',1)")
    now=call(1,"history")["history"]
    assert now[0]["rating_delta"] is None
    assert now[1]["rating_delta"]==0
    assert now[-1]["rating_delta"]==17
    print("PASS: both players' persisted history, draw, unranked zero, missing old points")
    # Ranking uses stored point changes and portable date boundaries.
    for period in ("all", "day", "week", "month"):
        leaders=call(1,"rating",{"period":period})["rating"]
        assert {item["id"]:item["score"] for item in leaders}=={1:15,2:8,3:0}, leaders
    friends=call(1,"rating",{"period":"all","friends":"1"})["rating"]
    assert {item["id"] for item in friends}=={1,2}
    assert call(1,"create",{"private":False},True)["code"] == r
    assert call(1,"active_room")["code"]==r
    first=call(3,"create",{"private":False},True)["code"]
    call(2,"join",{"code":first},True,status=400)
    assert call(3,"create",{"private":False},True)["code"]==first
    assert first in [room["code"] for room in call(2,"list")["rooms"]]
    call(3,"leave",{"code":first},True)
    print("PASS: ranking periods, friends-only ranking and newest public rooms")

    with connect() as db:
        assert db.execute("SELECT count(*) FROM matches WHERE room=?",(r,)).fetchone()[0]==3
    call(1,"leave",{"code":r},True)
    call(2,"leave",{"code":r},True)
    closed=call(2,"room",{"code":r})
    assert closed["room"]["closed"] and closed["closed_by"]==1 and closed["close_reason"]=="leave"
    assert closed["room"]["result"]=="draw" and closed["score"]=={"X":1,"O":1,"draw":1}
    print("PASS: ranked lifecycle, invitation, join retry, unauthorized join, invalid turn, win, rematch and closed-room exit.")
    print("PASS: migration, private chat between strangers, unread counts, scoped and bounded read, privacy, friend request/accept/remove, presence expiry, room chat separation.")
    # Explicit leave both before and during the match. Neither player can
    # make more moves, and no unfinished result or points is recorded.
    start_ratings=[call(u,"profile")["profile"]["rating"] for u in (1,2)]
    for quitter,started in ((1,False),(2,True),(1,True)):
        room=call(1,"create",{"ranked":True},True)["code"]
        call(2,"join",{"code":room},True)
        call(1,"ready",{"code":room},True)
        if started:
            call(2,"ready",{"code":room},True)
            call(1,"move",{"code":room,"index":0},True)
        remaining=3-quitter
        signal=online.hub.subscribe(remaining)
        call(quitter,"leave",{"code":room},True)
        assert signal.get_nowait()
        online.hub.unsubscribe(signal)
        state=call(remaining,"room",{"code":room})
        assert state["room"]["closed"] and not state["room"]["started"]
        assert not state["room"]["ready_x"] and not state["room"]["ready_o"]
        assert state["closed_by"]==quitter and state["close_reason"]=="leave"
        assert state["score"]=={"X":0,"O":0,"draw":0}
        call(remaining,"move",{"code":room,"index":1},True,status=400)
        call(remaining,"rematch",{"code":room},True,status=400)
        call(remaining,"leave",{"code":room},True)
        assert call(quitter,"room",{"code":room})["closed_by"]==quitter
    assert [call(u,"profile")["profile"]["rating"] for u in (1,2)]==start_ratings
    print("PASS: both players can close before/during the match; opposing client notified, unfinished points unchanged")

    # A client that closes its app or loses the network cannot leave the
    # other client waiting indefinitely. Simulate elapsed server time.
    room=call(1,"create",{"ranked":True},True)["code"]
    call(2,"join",{"code":room},True)
    call(1,"ready",{"code":room},True);call(2,"ready",{"code":room},True)
    with connect() as db:
        db.execute("UPDATE room_activity SET last_seen=? WHERE room=? AND user_id=2",
                   (int(time.time())-online.ROOM_IDLE_SECONDS+8,room))
    assert not call(1,"room",{"code":room})["room"]["closed"]
    # Bob reconnects within the grace period; heartbeat renews the lease.
    assert not call(2,"room",{"code":room})["room"]["closed"]
    with connect() as db:
        assert db.execute("SELECT last_seen FROM room_activity WHERE room=? AND user_id=2",(room,)).fetchone()[0]>=int(time.time())-1
        db.execute("UPDATE room_activity SET last_seen=? WHERE room=? AND user_id=2",
                   (int(time.time())-online.ROOM_IDLE_SECONDS-1,room))
    # Global profile presence is not room presence.
    call(2,"presence",post=True)
    signal=online.hub.subscribe(2)
    state=call(1,"room",{"code":room})
    assert state["room"]["closed"] and state["closed_by"]==2 and state["close_reason"]=="timeout"
    assert signal.get_nowait()
    online.hub.unsubscribe(signal)
    assert state["score"]=={"X":0,"O":0,"draw":0}
    assert call(2,"room",{"code":room})["room"]["closed"]
    assert [call(u,"profile")["profile"]["rating"] for u in (1,2)]==start_ratings
    print("PASS: short reconnect preserved; expired room lease closes and publishes without rating changes")

    solo=call(1,"create",{"private":False},True)["code"]
    with connect() as db:
        db.execute("UPDATE room_activity SET last_seen=? WHERE room=?",
                   (int(time.time())-online.ROOM_IDLE_SECONDS-1,solo))
    assert solo not in [r["code"] for r in call(2,"list")["rooms"]]
    call(2,"join",{"code":solo},True,status=400)
    assert call(1,"room",{"code":solo})["room"]["closed"]
    print("PASS: abandoned public waiting room hidden and cannot be joined")
