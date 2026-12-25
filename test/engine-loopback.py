"""Opt-in native CLI test. Use a new scratch directory, Pi, OpenCode and a private Rex.
A localhost chat-completions fixture requests a single read of a synthetic workspace.
No provider credentials or original account configuration are used.
"""
import json
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import sys
import threading
import time

home=Path(sys.argv[1]).resolve()
home.mkdir(mode=0o700)
root=Path(__file__).resolve().parents[1]
rex=Path(shutil.which('rex')).resolve()
address='unix://'+str(home/'s')
marker='Weekend rota QA sample 712'
review='rws catch-up . --brief-only --json'
class Endpoint(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        messages=body.get('messages',[])
        if review not in json.dumps(messages):
            self.send_error(400)
            return
        self.server.prompt=True
        tools=[t['function']['name'] for t in body.get('tools',[]) if 'function' in t]
        self.server.tools=tools
        if any(m['role']=='tool' for m in messages):
            self.server.received=marker in json.dumps(messages) and 'weekend attention' in json.dumps(messages)
            if not self.server.received:
                print('Tool returned',str([m['content'] for m in messages if m['role']=='tool'])[:250],flush=True)
            delta={'content':'Brief received.'}
            finish='stop'
        elif 'bash' in tools or 'shell' in tools:
            shell='bash' if 'bash' in tools else 'shell'
            args={'command':review}
            delta={'tool_calls':[{'index':0,'id':'call_rws','type':'function','function':{'name':shell,'arguments':json.dumps(args)}}]}
            finish='tool_calls'
        else:
            delta={'content':'No bash tool.'}
            finish='stop'
        self.send_response(200)
        self.send_header('Content-Type','text/event-stream')
        self.end_headers()
        for part,reason in [({'role':'assistant'},None),(delta,None),({},finish)]:
            msg=dict(id='chatcmpl-test',object='chat.completion.chunk',created=int(time.time()),
                     model='fixture',choices=[dict(index=0,delta=part,finish_reason=reason)])
            self.wfile.write(('data: '+json.dumps(msg)+'\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n')

def config(name,content):
    path=home/name
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(content))
def run(*args):
    return subprocess.check_output(args,text=True,env=env,cwd=home,timeout=12).strip()
def cli(*args):
    return json.loads(run(root/'bin/rws',*args,'--json'))
def terminal(*args):
    return run(rex,'--autostart=false','-S',address,*args,'-s',tab['sessionId'],'-b',tab['blockId'])

endpoint=ThreadingHTTPServer(('127.0.0.1',0),Endpoint)
threading.Thread(target=endpoint.serve_forever,daemon=True).start()
base='http://127.0.0.1:'+str(endpoint.server_port)+'/v1'
config('.pi/agent/models.json',dict(providers=dict(lab=dict(baseUrl=base,api='openai-completions',apiKey='local',models=[dict(id='fixture')]))))
config('.pi/agent/settings.json',dict(defaultProjectTrust='never',defaultProvider='lab',defaultModel='fixture'))
config('.config/opencode/opencode.json',dict(model='lab/fixture',providers=dict(lab=dict(name='QA',env=['LAB_API_KEY'],
    package='@opencode/ai/providers/openai-compatible',settings=dict(baseURL=base),models=dict(fixture=dict(name='Fixture'))))))
(home/'init.lua').touch()
env=dict(HOME=str(home),SHELL='/bin/zsh',TERM='xterm-256color',LANG='en_US.UTF-8',
         PATH=f"{root}/bin:{Path(shutil.which('pi')).parent}:{Path(shutil.which('opencode')).parent}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",
         REX_SERVER=address, REX_CONFIG=str(home/'init.lua'),RWS_REX=str(rex),RWS_HOME=str(home/'store'),
         PI_OFFLINE='1',PI_CODING_AGENT_DIR=str(home/'.pi/agent'),XDG_CONFIG_HOME=str(home/'.config'),
         XDG_DATA_HOME=str(home/'.local/share'),XDG_STATE_HOME=str(home/'.local/state'),XDG_CACHE_HOME=str(home/'.cache'),
         LAB_API_KEY='local',OPENCODE_DISABLE_AUTOUPDATE='true',OPENCODE_DISABLE_MODELS_FETCH='true')
server=subprocess.Popen([rex,'server','run','--listen',address,'--restore=false','--state-dir',home/'server','--config',home/'init.lua'],
    cwd=home,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(120):
        if (home/'s').is_socket(): break
        time.sleep(.05)
    assert json.loads(run(rex,'--autostart=false','-S',address,'server','status','--json'))['pid']==server.pid
    report={}
    for tool in ('pi','opencode'):
        endpoint.prompt=endpoint.received=False
        endpoint.tools=[]
        project=home/tool
        project.mkdir()
        wid=cli('new',tool,'--folder',project)['id']
        cli('note',wid,marker)
        cli('catch-up',wid,'config','--tool',tool,'--mode','brief',*(['--model','lab/fixture'] if tool=='pi' else []))
        tab=cli('catch-up',wid,'--open','--focus','weekend attention')
        for _ in range(38):
            if endpoint.received: break
            time.sleep(.25)
        screen=terminal('capture','--trim')
        (home/(tool+'.log')).write_text(screen)
        if not endpoint.received: print(tool,repr(screen[-640:]),endpoint.tools,flush=True)
        assert cli('note',wid)==marker
        report[tool]=dict(prompt=endpoint.prompt,workspace_and_focus_read=endpoint.received,note_unchanged=True)
        print(tool,report[tool],flush=True)
    (home/'results.json').write_text(json.dumps(report,indent=2))
    assert all(row['workspace_and_focus_read'] for row in report.values())
finally:
    server.terminate()
    server.wait(timeout=10)
    endpoint.shutdown()
    endpoint.server_close()
