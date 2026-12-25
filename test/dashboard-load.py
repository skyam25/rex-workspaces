"""Measure isolated dashboard PTY output and process-tree load on macOS.
Run with python3 test/dashboard-load.py [--ack] [--retina] [20 30 45 60].
No live workspace, running Rex process or user Chrome profile is used.
"""
import argparse, fcntl, json, os, pty, re, select, shutil, signal, statistics
import struct, subprocess, tempfile, termios, time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--ack', action='store_true', help='simulate immediate terminal graphics acknowledgements')
parser.add_argument('--retina', action='store_true', help='double physical pixel dimensions')
parser.add_argument('--while-file', type=Path, help='keep scrolling while this file exists, up to 5 minutes')
parser.add_argument('--rate', type=int, default=3, help='fallback terminal throughput in MB/s')
parser.add_argument('caps', type=int, nargs='*', default=[20, 30, 45, 60])
args = parser.parse_args()
clock = time.monotonic
node = shutil.which('node')
fixture = """
import {dispatch} from './core/actions.mjs';
const {id}=dispatch({action:'create',data:{name:'Research',folder:process.env.RWS_HOME}});
for(let i=0;i<160;i++)dispatch({action:'source.track',id,data:{
  path:'https://example.invalid/'+i,title:'Pilot research and interview findings '+i,
  scope:'Cohort '+(i%12)+' · week '+Math.floor(i/12),kind:'Research'
}});
console.log(id);
"""

def sample(pid):
    # Only process relationships, CPU time and RSS. No command arguments.
    rows = subprocess.check_output(['ps','-axo','pid=,ppid=,time=,rss='], text=True)
    info = {}
    for row in rows.splitlines():
        p, parent, used, rss = row.split()
        seconds = 0
        for part in used.split(':'):
            seconds = seconds*60+float(part)
        info[int(p)] = (int(parent), seconds, int(rss))
    ids = {pid}
    while True:
        children = {p for p, (parent, _, _) in info.items() if parent in ids}
        if not children-ids: break
        ids |= children
    assert len(ids)>3, 'expected viewer and isolated browser'
    return clock(), {p:info[p][1] for p in ids}, sum(info[p][2] for p in ids)/1024

def cpu(start, end):
    return round(100*sum(end[1][p]-start[1][p] for p in start[1].keys() & end[1].keys())/
                 (end[0]-start[0]),1)

def run(env, wid, cap):
    pid, fd = pty.fork()
    if pid == 0:
        os.execve(node,[node,str(root/'bin/rws'),'dashboard',wid,'--rexweb'],
                  dict(env, RWS_DASHBOARD_FPS=str(cap), RWS_DASHBOARD_MBPS=str(args.rate)))
    fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',40,120,0,0))
    scale = 2 if args.retina else 1
    probe = re.compile(rb'\x1b_Ga=q,i=(\d+),[^;]+;AAAA\x1b\\')
    tail, drawn, total = b'', False, 0
    frames = []
    def pump(until):
        nonlocal tail, drawn, total
        while clock()<until:
            if not select.select([fd],[],[],max(0,until-clock()))[0]: return
            chunk = os.read(fd,65536)
            if not chunk: raise RuntimeError('viewer stopped')
            total += len(chunk)
            data = tail+chunk
            for request, reply in [(b'\x1b[16t',b'\x1b[6;%d;%dt'%(20*scale,10*scale)),
                    (b'\x1b[?1016$p',b'\x1b[?1016;1$y'), (b'\x1b[c',b'\x1b[?62c')]:
                if data.rfind(request)+len(request)>len(tail) and request in data: os.write(fd,reply)
            # Chrome Pane emits one settle probe per draw, including partial tile batches.
            # Count each batch once. A terminal resize or idle probe isn't a frame.
            for m in re.finditer(rb'\x1b_Ga=[Tp],|'+probe.pattern, data):
                if m.end()<=len(tail): continue
                if not m[1]: drawn = True
                else:
                    if drawn: frames.append(clock())
                    drawn = False
                    if args.ack: os.write(fd,b'\x1b_Gi='+m[1]+b';OK\x1b\\')
            tail = data[-96:]
    def scroll(n):
        start = clock()
        for i in range(n):
            pump(start+i/60)
            os.write(fd,b'\x1b[<%d;%d;%dM'%(65 if (i//60)%2==0 else 64,500*scale,400*scale))
        pump(start+n/60)
    try:
        pump(clock()+2)
        assert frames, 'no frame received'
        idle = sample(pid)
        pump(clock()+1.5)
        idle_end = sample(pid)
        scroll(120)
        start = sample(pid)
        frames.clear()
        before = total
        if args.while_file:
            print('ready',flush=True)
            while args.while_file.exists() and clock()-start[0]<300:
                scroll(120)
        else:
            scroll(360)
        duration=clock()-start[0] if args.while_file else 6
        end = sample(pid)
        gaps = sorted(1000*(b-a) for a,b in zip(frames, frames[1:]))
        assert len(gaps)>5, 'dashboard failed to scroll'
        print(json.dumps(dict(cap=cap, ack=args.ack, scale=scale, rate=args.rate, frames=len(frames),
              seconds=round(duration,2), fps=round(len(frames)/duration,1), median_ms=round(statistics.median(gaps),1),
              p95_ms=round(gaps[int(len(gaps)*.95)],1), max_ms=round(max(gaps),1),
              cpu_pct=cpu(start,end), idle_pct=cpu(idle,idle_end),
              rss_mib=round(end[2]), MB_s=round((total-before)/duration/1e6,2))),flush=True)
    finally:
        try: os.write(fd,b'\x11')
        except OSError: pass
        deadline = clock()+5
        while clock()<deadline:
            if os.waitpid(pid,os.WNOHANG)[0]: break
            if select.select([fd],[],[],.05)[0]:
                try:
                    if not os.read(fd,65536): time.sleep(.02)
                except OSError: time.sleep(.02)
        else:
            os.close(fd)
            os.kill(pid,signal.SIGTERM)
            os.waitpid(pid,0)
            raise RuntimeError('viewer failed to exit cleanly')
        os.close(fd)

with tempfile.TemporaryDirectory(prefix='rws-load-') as store:
    env=dict(os.environ, RWS_HOME=store, RWS_REX=store+'/no-rex', TERM='xterm-256color',
             REX_BLOCK='block:00000000-0000-0000-0000-000000000002')
    for key in ['RWS_WORKSPACE','REX_SESSION']: env.pop(key,None)
    wid=subprocess.check_output([node,'--input-type=module','-e',fixture],text=True,env=env,cwd=root).strip()
    for cap in args.caps: run(env,wid,cap)
