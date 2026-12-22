from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"back-end"))
from limits import Limiter
from realtime import Hub
now=[0]
l=Limiter(clock=lambda:now[0],maximum_keys=2)
assert l.allow("alice",2,10)
assert l.allow("alice",2,10)
assert not l.allow("alice",2,10)
assert l.allow("bob",1,10)
assert not l.allow("charlie",1,10)
now[0]=10
assert l.allow("charlie",1,10)
assert l.allow("alice",2,10)
h=Hub(max_clients=3,per_identity=2)
a,b=h.subscribe(1),h.subscribe(1)
assert a and b and h.subscribe(1) is None
c=h.subscribe(2)
assert c and h.subscribe(3) is None
h.unsubscribe(a)
assert h.subscribe(3)
print("PASS: rolling-window rate limits, expiry, memory cap, WebSocket connection caps")
