"""Drive actual Rex Lua actions with scripted answers on a disposable local server.
Usage: python3 test/palette-runtime.py /path/to/server-binary [path/to/client-binary]
Scripted Mac UI, browser opener and agents. RWS_SMOKE_CODEX=1 starts the installed
Homebrew Codex with a disposable config and checks its sign-in screen without sending input.
"""
import json, os, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BINARY = Path(sys.argv[1]).resolve(strict=True)
NODE = Path(shutil.which("node")).resolve()
LUA = """
local answers = rex.json.decode([==[ANSWERS]==])
local function nextAnswer()
  assert(#answers > 0,"Unexpected prompt")
  return table.remove(answers,1)
end
local function pick(options)
  local title = nextAnswer()
  if title == false then return nil,"cancelled" end
  for _,row in ipairs(options.items) do
    if row.title == title or (options.title == "Tabs by folder" and
       row.subtitle and row.subtitle:find(title,1,true)) then return row.id end
  end
  error("Missing choice " .. title .. " in " .. options.title)
end
local function input(options)
  local value = nextAnswer()
  if value == false then return nil,"cancelled" end
  if value == true then return assert(options.value) end
  return value
end
local api = rex
local selected
local rex = setmetatable({
  ui={pick=pick,input=input},
  client={queue=function(name,args)
    assert(name=="session.select" and args.session_id and not selected)
    selected = args
  end},
  action=function(a)
    local invoke = a.run
    a.run=function(ctx)
      invoke(ctx)
      assert(#answers == 0,"Unused answers")
      return selected or {cancelled=true}
    end
    api.action(a)
  end
},{__index=api})
"""

def dry_run(home):
    project = home / "Projects" / "Example repo"
    project.mkdir(parents=True)
    (project / "docs").mkdir()
    (project / "docs/Read me.md").write_text("Sample project text\n")
    app = home / "app"
    for folder in ["core", "rex", "bin", "web", "integrations"]:
        shutil.copytree(ROOT / folder, app / folder)
    shutil.copy2(ROOT / "package.json",app)
    real_codex = os.environ.get("RWS_SMOKE_CODEX") == "1"
    tools = home / ".local/bin"
    tools.mkdir(parents=True)
    codex_home = home / ".codex"
    codex_home.mkdir()
    (codex_home / "config.toml").write_text('cli_auth_credentials_store = "file"\n')
    for agent in ("claude", "codex"):
        if real_codex and agent=="codex": continue
        stub = tools / agent
        stub.write_text('#!/bin/sh\necho "TEST AGENT $* $RWS_WORKSPACE"\nexec /bin/sleep 120\n')
        stub.chmod(0o700)
    opener = tools / "mock-open"
    opener.write_text('#!/bin/sh\nprintf "%s" "$1" > "' + str(home / "url") + '"\n')
    opener.chmod(0o700)
    # Stand-ins confined to this private server. Never touch the real browser.
    web = app / "integrations/web.mjs"
    fake = home / "fake-chrome"
    fake.write_text("#!/bin/sh\nexit 1\n")
    fake.chmod(0o700)
    rexweb = home / "Applications/RexWeb.app/Contents/MacOS/RexWeb"
    rexweb.parent.mkdir(parents=True)
    rexweb.touch()
    viewer = home / ".local/share/rex-workspaces/chrome-pane/src/chrome-pane.mjs"
    viewer.parent.mkdir(parents=True)
    viewer.touch()
    web.write_text(web.read_text().replace("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",str(fake))
        .replace("await lifetime(async (signal) => {", 'console.log("TEST WEB", typeof input === "string" ? url : new URL(url).origin); await delay(60000); return; await lifetime(async (signal) => {'))
    assert "TEST WEB" in web.read_text()
    cli = app / "bin/rws"
    cli.write_text(cli.read_text().replace("'/usr/bin/open'", repr(str(opener))))
    assert str(opener) in cli.read_text()
    # Leave agent paths out of the GUI environment. Run production lookup and
    # launch code unchanged, and fail closed if a fixture would hit a real agent.
    address = "unix://" + str(home/"s.sock")
    config = home / "init.lua"
    env = dict(PATH="/usr/bin:/bin:/usr/sbin:/sbin", CODEX_HOME=str(codex_home),
               HOME=str(home), SHELL="/bin/zsh", TMPDIR=str(home), TERM="xterm-256color",
               RWS_REX=str(Path(sys.argv[2]).resolve(strict=True) if len(sys.argv)>2 else BINARY), REX_SERVER=address, RWS_HOME=str(home/"state"),
               REX_CONFIG=str(config), LANG="en_US.UTF-8")
    def output(*args, script=None):
        return subprocess.check_output(args,cwd=app,env=env,text=True,input=script,timeout=20)
    def resolved(agent):
        return json.loads(output(NODE,"--input-type=module","-e",
            "import {agentExecutable} from './rex/adapter.mjs'; console.log(JSON.stringify(agentExecutable(process.argv[1])))",agent))
    for agent in ("codex","claude"):
        expected = Path("/opt/homebrew/bin/codex") if agent=="codex" and real_codex else tools/agent
        if resolved(agent) != str(expected): raise RuntimeError("Unexpected agent path for " + agent)
    output(NODE,"integrations/palette.mjs","--preview","--shortcut","--apply")
    def rex(*args,script=None):
        return output(BINARY,"--autostart=false","--server",address,*args,script=script)
    proc = subprocess.Popen([BINARY,"server","run","--listen",address,"--state-dir",home/"server",
                             "--config",config,"--restore=false"],env=env,cwd=app,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if (home/"s.sock").is_socket(): break
            time.sleep(.05)
        assert proc.poll() is None and (home/"s.sock").is_socket()
        status = json.loads(rex("server","status","--json"))
        assert status["session_count"] == 0
        print("Testing",status["rex_version"],flush=True)
        actions = rex("actions")
        def invoke(name,*answers,anchor=None):
            assert "rws_"+name in actions
            script = LUA.replace("ANSWERS",json.dumps(answers)) + config.read_text()
            result = json.loads(rex("do","-",*(["-s",anchor,"-b",anchor] if anchor else []),"--origin","key" if name=="workspace" else "palette","--action","rws_"+name,"--json",script=script))
            if result.get("cancelled"): return None
            sid = result["session_id"]
            assert sid.startswith("session:")
            blocks = json.loads(rex("block","ls","-s",sid,"--json"))["blocks"]
            win = result.get("window_id")
            if win:
                blocks = [b for b in blocks if b["window_id"] == win]
                assert blocks
            print(name, [b["label"] for b in blocks],flush=True)
            return sid, blocks
        def visible(block, marker):
            for _ in range(30):
                screen = rex("capture","-s",sid,"-b",block["block_id"],"--trim")
                if marker in screen: return
                time.sleep(.1)
            raise AssertionError((marker,screen[:320]))
        assert invoke("open","New workspace…",False) is None
        assert invoke("new","Example repo","Use this folder",False) is None
        assert invoke("new","Example repo","↑  Up to Projects","Go to folder…","Home",
                      "Go to folder…","Projects","Example repo","Go to folder…",False,
                      "Use this folder",False) is None
        assert invoke("new","Go to folder…","Enter folder path…","~/Projects/Example repo",
                      "docs","↑  Up to Example repo","Use this folder",False) is None
        assert not json.loads(rex("ls","--json"))["sessions"]
        name = "Example repo"
        sid, blocks = invoke("new",name,"Use this folder",True)
        assert len(blocks)==2
        panel = next(b for b in blocks if b["label"]=="RWS panel")
        visible(panel,"Tasks")
        assert invoke("open",name)[0] == sid
        for _ in range(2):
            assert panel in invoke("panel",name)[1]
        assert len(json.loads(rex("block","ls","-s",sid,"--json"))["blocks"])==2
        shell = next(b for b in blocks if b != panel)
        def current_tab():
            return json.loads(rex("session","inspect",sid,"--json"))["windows"][0]
        original = current_tab()
        assert invoke("sidebar",False,anchor=shell["block_id"]) is None
        assert current_tab() == original
        for _ in range(2):
            assert invoke("sidebar","Show or refresh folders",anchor=shell["block_id"]) is None
            tab = current_tab()
            assert tab["label"] == "~/Projects/Example repo  ·  Terminal",tab["label"]
            assert tab["layers"] == original["layers"]
            assert tab["focused_block_id"] == original["focused_block_id"]
        assert invoke("sidebar","Restore tab names",anchor=shell["block_id"]) is None
        assert current_tab() == original
        assert invoke("tabs","Refresh folders",False) is None
        assert invoke("tabs","RWS panel")[0] == sid
        view = json.loads(rex("session","inspect",sid,"--json"))
        assert view["windows"][0]["focused_block_id"] == panel["block_id"]
        listing = json.loads(output(NODE,cli,"tabs","--json"))
        assert any(f["path"]==str(project) for f in listing[0]["folders"])
        assert all(p["title"]!="RWS folders" for f in listing[0]["folders"] for p in f["panes"])
        native = "com.superlogical.fs.browser" in rex("block","types","--json")
        assert invoke("viewer",name,"docs","↑  Up to Example repo","Enter file path…",False,False) is None
        file_answers = ["docs","Read me.md"]
        for action in ("browser","viewer"):
            browser = action=="browser"
            _, result = invoke(action,name,*([] if browser and native else file_answers))
            if native:
                flavor = "com.superlogical.fs.browser" if browser else "com.superlogical.viewer.file"
                assert any(b["flavor"]==flavor for b in result)
            else:
                visible(result[-1],"Sample project text")
        for agent in ("codex","claude"):
            _, result = invoke(agent,name)
            if agent=="codex" and real_codex:
                visible(result[-1],"Sign in with ChatGPT")
                print("Installed Codex reached sign-in with a minimal server PATH",flush=True)
            else:
                visible(result[-1],"TEST AGENT "+("--no-daemon " if agent=="codex" else " ")+"w")
        (tools/"claude").rename(tools/"disabled")
        if resolved("claude") is None:
            assert invoke("claude","Cancel") is None
        _, result = invoke("dashboard",name)
        visible(result[-1],"Private dashboard")
        for _ in range(30):
            if (home/"url").exists(): break
            time.sleep(.1)
        url=(home/"url").read_text()
        assert url.startswith("http://127.0.0.1:") and "id=w" in url
        with urllib.request.urlopen(url.split("#")[0],timeout=3) as page:
            assert page.status == 200
        assert len(json.loads(rex("ls","--json"))["sessions"])==1
        assert invoke("chrome",False) is None
        _, result = invoke("chrome","http://localhost:3123",name)
        visible(result[-1],"TEST WEB http://localhost:3123/")
        _, result = invoke("dashboard_rex",name)
        visible(result[-1],"TEST WEB http://127.0.0.1:")
        assert (home/"url").read_text() == url
        assert "rws_workspace" in rex("keymap")
        def panes(session):
            return json.loads(rex("block","ls","-s",session,"--json"))["blocks"]
        before = panes(sid)
        assert invoke("workspace","Open project dashboard",anchor=shell["block_id"])[0] == sid
        assert len(panes(sid)) == len(before)
        def loose(label):
            s = json.loads(rex("new",label,"-c",str(project),"--json"))["session_id"]
            return s,panes(s)[0]["block_id"]
        sid, anchor = loose("Loose")
        def menu(*answers):
            return invoke("workspace",*answers,anchor=anchor)
        def current(expected=None, **scope):
            result=subprocess.run([NODE,cli,"current","--json"],cwd=project,
                env=dict(env,REX_BLOCK=anchor,**scope),text=True,capture_output=True,timeout=10)
            if expected is None:
                assert result.returncode and "No active workspace" in result.stderr,result.stderr
            else:
                assert result.returncode==0,result.stderr
                assert json.loads(result.stdout)["name"]==expected
        current()
        assert menu("Keep standalone") is None
        assert menu("Open "+name)[0] != sid
        assert menu("Link this session…",name,False) is None
        current()
        assert menu("Create workspace from this session…","Use focused folder","Second project","Create and link") is None
        current("Second project")
        output(NODE,"--input-type=module","-e","""
          import assert from 'node:assert/strict';
          import {dispatch} from './core/actions.mjs';
          import {list} from './core/store.mjs';
          const ws = list().find(w=>w.name==='Second project');
          const id = ws.id;
          const {hostId,instanceId,sessions}=dispatch({action:'rex.sessions',id});
          const current = sessions.find(s=>s.sessionId===ws.sessionId);
          assert.equal(current.linkedName,ws.name);
          const data = {...current,hostId,instanceId,previous:ws.sessionId};
          const link = patch => dispatch({action:'rex.link',id,data:{...data,...patch}});
          assert.throws(()=>link({previous:null}),/link changed/);
          assert.throws(()=>link({version:'stale'}),/layout or folders changed/);
          assert.throws(()=>link({instanceId:'stale'}),/server changed/);
          assert.throws(()=>link(sessions.find(s=>s.sessionId!==ws.sessionId)),/already linked/);
          assert.throws(()=>dispatch({action:'rex.create-linked',data:{...data,previous:null,
             folder:ws.folder,name:'Duplicate'}}),/already linked/);
          assert.equal(list().length,2);
        """)
        assert menu("Show project panel")[0] == sid
        assert menu("Show project panel")[0] == sid
        assert len(panes(sid))==2 and len({p["window_id"] for p in panes(sid)})==1
        assert menu("Unlink this session…","Unlink and keep tabs") is None
        current()
        assert menu("Keep standalone") is None and len(panes(sid))==2
        assert menu("Link this session…","Second project","Link this session") is None
        assert menu("Launch agent…",False) is None
        assert menu("Catch me up…",False) is None
        source, anchor = loose("Misc")
        rex("run","-s",source,"--split=right","--cwd",str(project/"docs"),"--json","--","/bin/sleep","90")
        ids={p["block_id"] for p in panes(source)}
        assert len(ids)==2
        assert menu("Move this tab to a workspace…","Second project",False) is None
        assert len(panes(source))==2
        assert menu("Move this tab to a workspace…","Second project","Move entire tab")[0]==sid
        assert ids.issubset({p["block_id"] for p in panes(sid)})
        current("Second project")
        previous=sid
        sid,anchor=loose("Replacement")
        assert menu("Link this session…","Second project","Link this session") is None
        current("Second project")
        assert len(panes(previous))==4
        if not real_codex:
            for answers in [("Launch agent…","Codex"),("Catch me up…","Brief me only")]:
                destination, result = menu(*answers)
                assert destination==sid
                visible(result[-1],"TEST AGENT --no-daemon")
        assert menu("Unlink this session…","Unlink and keep tabs") is None
        current()
        print("All thirteen palette flows passed. Native file blocks:",native,flush=True)
    finally:
        proc.terminate()
        proc.wait(timeout=12)

with tempfile.TemporaryDirectory(dir="/private/tmp",prefix="rws-palette-") as folder:
    dry_run(Path(folder))
