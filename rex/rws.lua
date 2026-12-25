-- The installer can opt into a single workspace shortcut. No startup automation.
return function(node, root, preview, rexweb, chrome)
  local function run(...)
    local res, err = rex.exec({node, root .. "/integrations/action.mjs", ...}, {timeout=30})
    if not res then error(err, 0) end
    if not res.ok then error(res.stderr ~= "" and res.stderr or "RWS timed out. Check the session before retrying.", 0) end
    return rex.json.decode(res.stdout)
  end
  local function answer(value, why, detail)
    if not value and why and why ~= "cancelled" then
      error(detail or ("Rex prompt unavailable (" .. why .. "). Run this from the Mac palette."), 0)
    end
    return value
  end
  local function choose(title, rows, placeholder)
    return answer(rex.ui.pick{title=title, items=rows, placeholder=placeholder or "Filter…"})
  end
  local function text(options)
    local value = answer(rex.ui.input(options))
    if value and value:match("%S") then return value end
  end
  -- Folder navigation stays in the Mac command palette. For files, the
  -- helper confines navigation and the final target to the chosen project.
  local function browse(id)
    local path
    while true do
      local dir
      if id then dir = run("files",id,path or "") else dir = run("folders",path or "") end
      local key = choose(dir.title,dir.rows,id and "Filter files…" or "Filter folders…")
      if not key then return end
      if key == "use" then return dir.path
      elseif key == "up" then path=dir.parent
      elseif key == "go" then
        local place = choose("Go to folder",dir.places,"Locations…")
        if place == "manual" then
          place = text{title="Go to folder",placeholder="~/Projects",confirm="Browse"}
        end
        -- Cancel a jump to return to the folder you were browsing.
        path = place or dir.path
      elseif key == "manual" then
        local file = text{title="File in project",placeholder="README.md",confirm="View file"}
        if file then return file end
      else
        local entry = dir.entries[tonumber(key)]
        path = (dir.path == "/" and "" or dir.path) .. "/" .. entry.name
        if not entry.folder then return path end
      end
    end
  end
  local function workspace(action)
    if action ~= "new" then
      local rows = {}
      for _,ws in ipairs(run("list")) do
        local badge = ws.waiting > 0 and (ws.waiting .. " waiting") or ""
        table.insert(rows,{id=ws.id,title=ws.name,subtitle=ws.folder,icon="folder",detail=badge})
      end
      table.insert(rows,{id="+",title="New workspace…",subtitle="Choose an existing project folder",icon="plus"})
      local key = choose(#rows == 1 and "Create your first workspace" or "Choose a workspace",rows)
      if key ~= "+" then return key end
    end
    local folder = browse()
    if not folder then return end
    local name = text{title="Workspace name",value=folder:match("([^/]+)$") or "",confirm="Create workspace"}
    if name then return run("create",name,folder) end
  end
  -- Use the invoking session's native tab rows. No terminal or split is created.
  local function sidebar()
    local view = assert(rex.session.view{})
    local mode = choose("Sidebar folders · " .. view.label,{
      {id="show",title="Show or refresh folders",subtitle="Update this session’s tab names on all clients",icon="folder"},
      {id="restore",title="Restore tab names",subtitle="Undo folder labels in this session"}
    })
    if not mode then return end
    local tabs = {}
    for _,w in ipairs(view.windows or {}) do
      local tab = {id=w.window_id,label=w.label,panes={}}
      if mode == "show" then
        for _,layer in ipairs(w.layers or {}) do
          for _,b in ipairs(layer.blocks or {}) do
            if b.creator_name == "com.superlogical.terminal" and b.label ~= "RWS folders" then
              local id = {session_id=view.session_id,block_id=b.block_id}
              local proc = rex.block.call(b.creator_name,"process",id)
              local fg = proc and proc.foreground
              if fg and fg.cwd and fg.cwd ~= "" and not proc.last_exit then
                local title = rex.block.call(b.creator_name,"title",id) or {}
                local pane = {cwd=fg.cwd,home=proc.home,program=fg.name}
                if not title.owner or title.owner.pid == fg.pid then pane.title=title.title end
                if b.block_id == w.focused_block_id then table.insert(tab.panes,1,pane)
                else table.insert(tab.panes,pane) end
              end
            end
          end
        end
      end
      if mode == "restore" or #tab.panes > 0 then table.insert(tabs,tab) end
    end
    if #tabs == 0 then return end
    local res,err = rex.exec({node,root .. "/rex/labels.mjs"},
      {stdin=rex.json.encode({mode=mode,tabs=tabs}),timeout=10})
    if not res then error(err,0) end
    if not res.ok then error(res.stderr,0) end
    local changes = rex.json.decode(res.stdout)
    local latest = assert(rex.session.view{session_id=view.session_id})
    for _,w in ipairs(latest.windows or {}) do
      for _,change in ipairs(changes) do
        if w.window_id == change.id and w.label == change.expected then
          assert(rex.session.set_window_label{session_id=view.session_id,window_id=w.window_id,label=change.label})
        end
      end
    end
  end
  local function confirm(title, button, detail, folders)
    local items = {
      {id="cancel", title="Cancel", subtitle="Leave sessions and tabs as they are"},
      {id="yes", title=button, subtitle=detail}
    }
    for i,path in ipairs(folders or {}) do
      table.insert(items,{id="folder:" .. i,title=path,detail="Current folder"})
    end
    return choose(title, items) == "yes"
  end

  local function go(result)
    rex.client.queue("session.select",{session_id=result.sessionId,window_id=result.windowId})
  end

  -- Take the session and window from the invocation, never a global last-used workspace.
  local function workspaceMenu(ctx)
    local view = rex.session.view{}
    if not view then
      local id = workspace("open")
      if id then go(run("open",id)) end
      return
    end
    if ctx and ctx.session_id and view.session_id ~= ctx.session_id then
      error("Session changed. Open the workspace menu again.",0)
    end
    local tab
    for _,w in ipairs(view.windows) do
      if w.window_id == ((ctx and ctx.window_id) or view.active_window_id) then tab=w end
    end
    if not tab then return end
    local c = run("session-menu",view.session_id,rex.json.encode({
      windowId=tab.window_id,blockId=(ctx and ctx.block_id) or tab.focused_block_id
    }))
    local w,rows = c.owner,{}
    local function item(id,title,subtitle,detail)
      table.insert(rows,{id=id,title=title,subtitle=subtitle,detail=detail})
    end
    local function describe(folders)
      if #folders == 0 then return "No reported folders" end
      return (#folders > 1 and "Mixed folders · " or "") .. table.concat(folders," · ")
    end
    local stats = c.tabs .. " tabs · " .. c.panes .. " panes · " .. describe(c.folders)
    local title = "Standalone · " .. c.label
    if w then
      title = (w.archived and "Archived · " or "Workspace · ") .. w.name
      if not w.archived then
        item("home","Open project dashboard",rexweb and "Return to the dashboard or open it in Rex" or "Open in external browser")
        item("catch","Catch me up…",w.review .. " · " .. w.mode .. " · uses your agent account")
        item("agent","Launch agent…","Choose an engine and working folder")
        item("side","Show project panel","Focus the panel or open a right split",w.waiting .. " waiting")
        if preview then item("files","Browse project files…",w.folders[1]) end
        item("rename","Rename Rex session…","Only change the sidebar label")
      end
    else
      item("none","Keep standalone","Continue without a workspace or shared context")
      for _,m in ipairs(c.choices or {}) do
        if m.suggested then item("suggest:" .. m.id,"Open " .. m.name,"Folder match only · leave this session standalone",m.folder) end
      end
      if #(c.choices or {}) > 0 then item("link","Link this session…",stats) end
      item("create","Create workspace from this session…",c.folder or "Choose a project folder")
    end
    if #(c.choices or {}) > 0 then
      item("move","Move this tab to a workspace…",c.tabPanes .. " panes · " .. describe(c.tabFolders))
    end
    item("open","Open another workspace…","Switch sessions without changing this link")
    item("folders","Sidebar folders…","Show or restore folder labels for this session")
    item("activity","Show activity by session","Use the Rex activity sidebar")
    if w then item("unlink","Unlink this session…","Keep running tabs and project history") end
    local k=choose(title,rows,"Find a workspace action…")
    if not k or k=="none" then return end
    if k=="folders" then return sidebar() end
    if k=="rename" then return rex.client.queue("session.rename",{}) end
    if k=="activity" then return rex.client.queue("client.sidebar.activity.by_session",{}) end
    if k=="open" or k:sub(1,8)=="suggest:" then
      local id
      if k=="open" then id=workspace("open") else id=k:sub(9) end
      if id then go(run("open",id)) end
      return
    end
    local data={sessionId=c.sessionId,version=c.version,windowId=c.windowId,
      previous="",hostId=c.hostId,instanceId=c.instanceId}
    if k=="link" or k=="move" then
      local targets={}
      for _,m in ipairs(c.choices) do
        table.insert(targets,{id=m.id,title=m.name,subtitle=m.folder,
          detail=m.previous~="" and ("Linked · " .. m.previous:sub(-8)) or (m.suggested and "Folder match" or nil)})
      end
      local key=choose(k=="link" and "Link this Rex session to…" or "Move the whole tab to…",targets)
      if not key then return end
      for _,m in ipairs(c.choices) do
        if key==m.id then
          data.previous=m.previous
          if k=="link" then
            local before=m.previous~="" and ("Replace link " .. m.previous:sub(-8) .. ". Old tabs stay open. ") or ""
            if confirm("Link " .. c.label .. " to " .. m.name .. "?", "Link this session",
              before .. "No folders or chats imported. " .. stats, c.folders) then
              run("link",key,rex.json.encode(data))
            end
          elseif confirm("Move all " .. c.tabPanes .. " panes to " .. m.name .. "?",
            "Move entire tab",(c.tabs==1 and "This is the last tab. " or "Other tabs stay here. ") ..
            "Running processes keep their settings.",c.tabFolders) then
            go(run("move-tab",key,rex.json.encode(data)))
          end
          return
        end
      end
    elseif k=="create" then
      if c.folder then
        local use=choose("Choose the project folder",{
          {id="here",title="Use focused folder",subtitle=c.folder},
          {id="browse",title="Choose another folder…"}
        })
        if not use then return end
        if use=="here" then data.folder=c.folder end
      end
      if not data.folder then data.folder=browse() end
      if not data.folder then return end
      data.name=text{title="New workspace name",value=data.folder:match("([^/]+)$") or "",confirm="Continue"}
      if data.name and confirm("Create " .. data.name .. " and link " .. c.label .. "?",
          "Create and link", "Only " .. data.folder .. " · History and auto-context stay off. " .. stats,c.folders) then
        run("create-linked","",rex.json.encode(data))
      end
    elseif k=="unlink" then
      data.previous=c.sessionId
      if confirm("Unlink " .. w.name .. "?", "Unlink and keep tabs",
          "Existing programs keep their environment. Registered agents leave the active list. History stays in RWS.") then
        run("unlink",w.id,rex.json.encode(data))
      end
    elseif k=="agent" then
      local tools={}
      for _,id in ipairs({"codex","claude","pi","opencode"}) do
        local info=c.engines[id]
        if info.installed then table.insert(tools,{id=id,title=info.label}) end
      end
      if #tools==0 then error("No supported agents found on the server.",0) end
      local tool=choose("Launch in " .. w.name,tools)
      if not tool then return end
      local folder=w.folders[1]
      if #w.folders>1 then
        local folders={}
        for _,f in ipairs(w.folders) do table.insert(folders,{id=f,title=f}) end
        folder=choose("Working folder",folders)
      end
      if folder then go(run("agent",w.id,rex.json.encode({tool=tool,folder=folder}))) end
    elseif k=="catch" then
      local modes={
        {id="brief",title="Brief me only",subtitle="Check project records and connected Codex history"},
        {id="review",title="Review and propose updates",subtitle="Ask before saving local changes"}
      }
      if w.mode=="review" then modes[1],modes[2]=modes[2],modes[1] end
      local mode=choose("Catch me up · " .. w.review,modes)
      if mode then go(run("catch-up",w.id,rex.json.encode({mode=mode}))) end
    elseif k=="side" then go(run("project-panel",w.id))
    elseif k=="home" then go(run(rexweb and "dashboard_rex" or "dashboard",w.id))
    elseif k=="files" then
      if run("nativeBrowser") then go(run("browser",w.id))
      else
        local path=browse(w.id)
        if path then go(run("viewer",w.id,path)) end
      end
    end
  end
  local function perform(action,ctx)
    if action=="workspace" then return workspaceMenu(ctx) end
    if action == "sidebar" then return sidebar() end
    if action == "tabs" then
      while true do
        local tabs = run("tabs")
        local key = choose("Tabs by folder",tabs.rows,"Filter by host, folder, program or title…")
        if not key then return end
        if key ~= "refresh" then
          local target = tabs.targets[tonumber(key)]
          local result = run("jump",rex.json.encode(target))
          rex.client.queue("session.select",{session_id=result.sessionId,window_id=result.windowId})
          return
        end
      end
    end
    if (action == "claude" or action == "codex") and not run("installed",action) then
      local other = action == "claude" and "codex" or "claude"
      local rows = {{id="cancel",title="Cancel",subtitle="Install " .. action .. " on the Rex server PATH first."}}
      if run("installed",other) then
        table.insert(rows,{id=other,title=other == "codex" and "Launch Codex instead…" or "Launch Claude Code instead…",icon="terminal"})
      end
      if choose(action .. " unavailable",rows) ~= other then return end
      action=other
    end
    local url
    if action == "chrome" then
      url = text{title="Development URL",value="http://localhost:3000",confirm="Open in Chrome"}
      if not url then return end
    end
    local id = workspace(action)
    if not id then return end
    local result
    if action == "chrome" then
      result = run(action,id,url)
    elseif action == "viewer" or (action == "browser" and not run("nativeBrowser")) then
      local path = browse(id)
      if not path then return end
      result = run("viewer",id,path)
    else
      result = run(action == "new" and "open" or action,id)
    end
    rex.client.queue("session.select",{session_id=result.sessionId,window_id=result.windowId})
  end
  local function install(action, title)
    rex.action{
      name="rws_" .. action, title="RWS · " .. title,
      run=function(ctx) perform(action,ctx) end
    }
  end
  install("workspace","Workspace menu…")
  install("tabs","Tabs by folder…")
  install("sidebar","Sidebar folders…")
  install("new","New workspace…")
  install("open","Open workspace…")
  install("panel","Open terminal panel…")
  if rexweb then install("dashboard_rex","Open dashboard in Rex…") end
  if chrome then install("chrome","Open Chrome development pane…") end
  install("dashboard","Open dashboard in external browser…")
  install("claude","Launch Claude Code…")
  install("codex","Launch Codex…")
  if preview then
    install("browser","Browse project files…")
    install("viewer","View project file…")
  end
end
