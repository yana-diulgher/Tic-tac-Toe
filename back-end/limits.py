"""Small bounded, thread-safe limiter for the single Gunicorn worker."""
from collections import deque
from threading import Lock
from time import monotonic

class Limiter:
    def __init__(self, clock=monotonic, maximum_keys=12000):
        self.clock, self.maximum_keys = clock, maximum_keys
        self.buckets = {}
        self.lock = Lock()
        self.last_cleanup = 0

    def allow(self, key, limit, window):
        now = self.clock()
        with self.lock:
            if now-self.last_cleanup >= 30 or len(self.buckets)>=self.maximum_keys:
                self.buckets = {k:(q,w) for k,(q,w) in self.buckets.items() if q and now-q[-1]<w}
                self.last_cleanup = now
            if key not in self.buckets:
                if len(self.buckets)>=self.maximum_keys:
                    return False
                self.buckets[key] = (deque(),window)
            q,_ = self.buckets[key]
            while q and now-q[0] >= window:
                q.popleft()
            if len(q)>=limit:
                return False
            q.append(now)
            return True

# Requests are keyed by source address (unauthenticated) or signed session user.
POLICIES = {
    "login": (15,60),
    "register": (8,600),
    "create": (12,60),
    "join": (30,60),
    "send": (40,60),
    "invite": (10,60),
    "friend": (12,60),
    "avatar": (8,60),
}
