"""macOS integration smoke. Only a loopback fixture and a disposable profile."""
import re, sys, fcntl, http.server, os, pty, select, shutil, signal, struct, termios, threading, time, tempfile
from pathlib import Path

class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/position/'):
            self.server.positions.append(tuple(map(float, self.path.split('/')[2:])))
            self.send_response(204)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header('Content-Type','text/html')
        self.end_headers()
        if self.path == '/scroll':
            self.wfile.write(b'''<style>body {width:300vw;height:300vh}</style>
                <script>onscroll=()=>fetch('/position/'+scrollX+'/'+scrollY)</script>''')
        elif self.path == '/links':
            self.wfile.write(('<title>Fixture</title><a target="_blank" rel="noreferrer" href="http://localhost:'
                + str(self.server.server_port) + '/">Open source</a>').encode())
        else:
            self.wfile.write(b'<title>RWS Chrome Test</title><body style="background:#127c54">Development pane</body>')
    def log_message(self,*args): pass

links = '--links' in sys.argv
scroll = '--scroll' in sys.argv
dashboard = '--dashboard' in sys.argv or links or scroll
with tempfile.TemporaryDirectory() as store, http.server.ThreadingHTTPServer(('127.0.0.1',0),Page) as server:
    server.positions = []
    url = 'http://127.0.0.1:' + str(server.server_port)
    node = shutil.which('node')
    start_time = time.monotonic()
    pid, fd = pty.fork()
    if pid == 0:
        args = ['dashboard','--rexweb'] if dashboard else ['chrome',url]
        env = dict(os.environ, TERM='xterm-256color', RWS_HOME=store, RWS_REX=store+'/no-server')
        if dashboard:
            env['REX_BLOCK']='block:00000000-0000-0000-0000-000000000001'
            env.pop('REX_SESSION',None)
            env.pop('RWS_WORKSPACE',None)
        root = Path(__file__).resolve().parents[1]
        if links or scroll:
            os.chdir(root)
            code = "import {dashboardPane} from './integrations/web.mjs'; await dashboardPane(process.argv[1])"
            os.execve(node,[node,'--input-type=module','-e',code,url+('/scroll' if scroll else '/links')], env)
        os.execve(node,[node,str(root/'bin/rws'),*args], env)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',40,100,0,0))
    data = bytearray()
    def pump(marker, seconds):
        start = len(data)
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if not select.select([fd],[],[],max(0,min(.05,end-time.monotonic())))[0]: continue
            try: part = os.read(fd,65536)
            except OSError: break
            if not part: break
            data.extend(part)
            if b'\x1b[16t' in part: os.write(fd,b'\x1b[6;20;10t')
            if b'\x1b[?1016$p' in part: os.write(fd,b'\x1b[?1016;1$y')
            if b'\x1b[c' in part: os.write(fd,b'\x1b[?62c')
            if data.find(marker,start) >= 0: return True
        return False
    try:
        assert pump(b'\x1b_Ga=T',20), repr(bytes(data[-300:]))
        if dashboard:
            print('First dashboard image after',round(1000*(time.monotonic()-start_time)),'ms',flush=True)
            assert b'Rex Workspaces' in data and b'Connecting to Chrome' not in data
            assert b']2;Chrome' not in data and b'token=' not in data and b'127.0.0.1' not in data
        elif b'RWS Chrome Test' not in data:
            assert pump(b'RWS Chrome Test',6), 'missing fixture title'
        # Simulate a horizontal divider drag and a vertical one. Count
        # cached placements separately from full PNG uploads and wipes.
        pump(b'never-a-marker',.75)
        if dashboard:
            dimensions = re.findall(rb'\x1b_Ga=T,[^;]*?c=(\d+),r=(\d+),',data)
            print('Startup placements',dimensions[:6],flush=True)
            assert dimensions[:1] == [(b'100',b'40')], 'first frame did not fill all rows'
        if scroll:
            # A diagonal gesture reaches the terminal as a sequence of
            # independent horizontal and vertical reports. Check actual CSS pixels.
            def gesture(*buttons):
                os.write(fd,b''.join(b'\x1b[<%d;350;260M' % b for b in buttons))
                pump(b'never-a-marker',.3)
            gesture(67,65,67,65)
            gesture(66,64)
            gesture(67,66)
            positions = server.positions
            print('Scroll positions',positions,flush=True)
            assert positions and all(x == 0 for x,y in positions), 'horizontal drift'
            assert max(y for x,y in positions)==64 and positions[-1]==(0,32), 'incorrect distance or reversal'
            gesture(69)
            assert positions[-1]==(32,32), 'Shift+wheel did not pan intentionally'
        if dashboard and not links and not scroll and os.getenv('RWS_EVIDENCE'):
            import base64
            chunks = re.findall(rb'\x1b_G([^;]+);([A-Za-z0-9+/=]+)\x1b\\',data)
            full = None
            for header, body in chunks:
                if b'a=T' in header:
                    full = bytearray() if b'c=100,r=40,' in header else None
                if full is not None:
                    full.extend(body)
                    if b'm=1' not in header:
                        (Path(os.environ['RWS_EVIDENCE'])/'dashboard.png').write_bytes(base64.b64decode(full))
                        full = None
        for axis in ('width','height'):
            start = len(data)
            for step in range(1,19):
                rows, cols = (40,100-step) if axis == 'width' else (40-step,82)
                fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',rows,cols,0,0))
                pump(b'never-a-marker',.025)
            release = len(data)
            last = time.monotonic()
            during = bytes(data[start:release])
            preview = during.count(b'\x1b_Ga=p,')
            settled = b'\x1b_Ga=T,'
            assert pump(settled,5), 'final size missing'
            elapsed = round((time.monotonic()-last)*1000)
            assert ('c=%d,r=%d,' % (cols,rows if dashboard else rows-1)).encode() in data[release:]
            frames = data[start:].count(b'\x1b_Ga=T,')
            wipes = data[start:].count(b'\x1b_Ga=d,d=A,')
            print(axis, '18 changes,',preview,'cached placements,',frames,'PNG frames,',
                  wipes,'wipes,',elapsed,'ms from end of drag to final dimensions',flush=True)
            if '--baseline' not in sys.argv:
                assert preview >= 5 and wipes == 0
                assert not re.search(rb'\x1b_Ga=T,',during)
            pump(b'never-a-marker',.25)
        if dashboard:
            assert b'token=' not in data and b'127.0.0.1' not in data
        if links:
            os.write(fd,b'\t')
            pump(b'never-a-marker',.15)
            os.write(fd,b'\r')
            assert pump(b'RWS Chrome Test',5), 'linked page missing'
            assert b'localhost' in data, 'source address hidden'
        if not dashboard or links:
            os.write(fd,b'\x0c')
            assert pump(b'Enter go',4), 'missing address bar'
            os.write(fd,b'\x1b')
            time.sleep(.4)
            if links: print('Link opened with an address bar and browser controls.')
        os.write(fd,b'\x11')
        assert pump(b'\x1b[?1049l',5), 'terminal was not restored'
        print('Full-height dashboard and terminal restoration passed.' if dashboard else
              'Chrome rendered the test page, opened the address bar and restored the terminal.')
    finally:
        os.close(fd)
        server.shutdown()
        for _ in range(100):
            child, status = os.waitpid(pid,os.WNOHANG)
            if child: break
            time.sleep(.1)
        else:
            os.kill(pid,signal.SIGTERM)
            os.waitpid(pid,0)
            raise RuntimeError('Viewer failed to exit')
