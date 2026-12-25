-- Experimental Rex Server 1.1.0-preview.2 block, not loaded by the RWS installer.
-- A local controller supplies display text from RWS. No file access or shell actions.
local function clean(value)
  if type(value) ~= "string" then return "" end
  return (value:gsub("%c", " "))
end

rex.block_type{
  name = "rws.project.overview",
  title = "Project",
  methods = {
    refresh = {
      args = {
        type = "object",
        properties = {
          project = {type = "string"},
          name = {type = "string"},
          decisions = {type = "array", items = {type = "string"}},
          sources = {type = "array", items = {type = "string"}},
          conversations = {type = "array", items = {type = "string"}},
        },
        required = {"project", "name", "decisions", "sources", "conversations"},
      },
      run = function(self, data)
        if not self.options.project or data.project ~= self.options.project then
          return {updated = false}
        end
        self.cache.overview = data
        self:redraw()
        return {updated = true}
      end,
    },
  },
  draw = function(self, canvas)
    local data = self.cache.overview
    if not data then
      canvas:print(1, 1, "Waiting for project data")
      return
    end
    local y = 1
    local function line(text)
      if y <= canvas.height then canvas:print(1, y, clean(text)) end
      y = y + 1
    end
    local function group(title, rows, count)
      y = y + 1
      line(title)
      if #rows == 0 then line("  None") end
      for i = 1, math.min(count, #rows) do line("  " .. clean(rows[i])) end
      if #rows > count then line("  +" .. (#rows - count) .. " more") end
    end
    line(clean(data.name) .. "  /  Project")
    group("Current decisions", data.decisions, 3)
    group("Sources to check", data.sources, 4)
    group("Conversations", data.conversations, 3)
  end,
}
