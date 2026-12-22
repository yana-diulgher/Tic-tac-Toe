"""Browser relay logic; native LAN remains independent from the server."""
import sys, types, time
from pathlib import Path
class Blueprint:
    def __init__(self,*args): pass
    def route(self,*args,**kwargs): return lambda f:f
req=types.SimpleNamespace(method="POST",data={},get_json=lambda silent=True:req.data)
session={}
flask=types.ModuleType("flask")
flask.Blueprint=Blueprint;flask.request=req;flask.session=session
flask.jsonify=lambda *a,**kw:a[0] if a else kw
flask.send_from_directory=lambda *a:None
sys.modules["flask"]=flask
sys.path.insert(0,str(Path(__file__).parent/"../back-end"))
import lan
def call(who,code=None,action=None):
    session["lan_id"]=who
    req.method="POST" if action else "GET"
    req.data={"action":action} if action else {}
    result=lan.create() if code is None else lan.room(code)
    return result if isinstance(result,tuple) else (result,200)
code=call("host")[0]["code"]
assert call("guest",code,"join")[0]["ready"]
assert call("guest",code,"leave")==({"left":True},200)
assert call("host",code)[1]==404
code=call("host")[0]["code"]
assert call("guest",code,"join")[1]==200
assert call("host",code,"leave")[1]==200
assert call("guest",code)[1]==404
code=call("host")[0]["code"]
lan.rooms[code]["seen_x"]=time.monotonic()-lan.LAN_IDLE_SECONDS-1
assert call("guest",code,"join")[1]==404
code=call("host")[0]["code"]
other=call("other")[0]["code"]
assert call("host",other,"join")[1]==409
assert call("host")[0]["code"]!=code
assert call("host",code)[1]==404
print("PASS: browser-room host and guest exit, timeout, duplicate room prevention")
