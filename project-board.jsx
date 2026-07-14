import React, { useState, useEffect, useCallback, useRef } from "react";
import { Bell, Plus, LogOut, X, MessageSquare, UserPlus, ChevronRight, ChevronLeft, Calendar, Check, LayoutGrid, Loader2 } from "lucide-react";

const DATA_KEY = "app-data";
const COLORS = ["#2F6F63", "#D9A441", "#7A5CC6", "#C4553F", "#3A6EA5", "#8B8360"];

function colorFor(name) {
  if (!name) return COLORS[0];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
  return COLORS[Math.abs(h) % COLORS.length];
}
function initials(name) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return (parts[0][0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
}
function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const DEFAULT_COLUMNS = [
  { id: "todo", name: "To Do" },
  { id: "inprogress", name: "In Progress" },
  { id: "done", name: "Done" },
];

const emptyData = () => ({ users: {}, projects: {}, tasks: {}, notifications: {} });

export default function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ username: "", password: "", displayName: "" });
  const [authError, setAuthError] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectForm, setNewProjectForm] = useState({ name: "", description: "" });
  const [showInvite, setShowInvite] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [showNewTask, setShowNewTask] = useState(null); // columnId or null
  const [newTaskForm, setNewTaskForm] = useState({ title: "", description: "", assignee: "", dueDate: "" });
  const [openTaskId, setOpenTaskId] = useState(null);
  const [commentText, setCommentText] = useState("");
  const [showNotifs, setShowNotifs] = useState(false);
  const pollRef = useRef(null);

  // ---------- storage helpers ----------
  const fetchLatest = useCallback(async () => {
    try {
      const res = await window.storage.get(DATA_KEY, true);
      const parsed = res ? JSON.parse(res.value) : emptyData();
      return parsed;
    } catch (e) {
      return emptyData();
    }
  }, []);

  const persist = useCallback(async (mutator) => {
    // read-modify-write against the latest copy to reduce lost updates
    const latest = await fetchLatest();
    const next = mutator(latest);
    await window.storage.set(DATA_KEY, JSON.stringify(next), true);
    setData(next);
    return next;
  }, [fetchLatest]);

  useEffect(() => {
    (async () => {
      const d = await fetchLatest();
      setData(d);
      setLoading(false);
    })();
  }, [fetchLatest]);

  // poll for live updates
  useEffect(() => {
    if (!currentUser) return;
    pollRef.current = setInterval(async () => {
      const d = await fetchLatest();
      setData(d);
    }, 3500);
    return () => clearInterval(pollRef.current);
  }, [currentUser, fetchLatest]);

  const notify = useCallback((base, username, message) => {
    if (!username) return base;
    const list = base.notifications[username] ? [...base.notifications[username]] : [];
    list.unshift({ id: genId("n"), message, createdAt: Date.now(), read: false });
    return { ...base, notifications: { ...base.notifications, [username]: list.slice(0, 50) } };
  }, []);

  // ---------- auth ----------
  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthError("");
    const uname = authForm.username.trim().toLowerCase();
    if (!uname || !authForm.password) { setAuthError("Enter a username and password."); return; }
    const latest = await fetchLatest();
    if (authMode === "signup") {
      if (latest.users[uname]) { setAuthError("That username is taken."); return; }
      const next = {
        ...latest,
        users: { ...latest.users, [uname]: { username: uname, password: authForm.password, displayName: authForm.displayName.trim() || uname, createdAt: Date.now() } },
      };
      await window.storage.set(DATA_KEY, JSON.stringify(next), true);
      setData(next);
      setCurrentUser(uname);
    } else {
      const u = latest.users[uname];
      if (!u || u.password !== authForm.password) { setAuthError("Username or password is wrong."); return; }
      setData(latest);
      setCurrentUser(uname);
    }
  };
  const logout = () => { setCurrentUser(null); setSelectedProjectId(null); setAuthForm({ username: "", password: "", displayName: "" }); };

  // ---------- project actions ----------
  const createProject = async (e) => {
    e.preventDefault();
    if (!newProjectForm.name.trim()) return;
    const id = genId("proj");
    const next = await persist((base) => ({
      ...base,
      projects: {
        ...base.projects,
        [id]: {
          id, name: newProjectForm.name.trim(), description: newProjectForm.description.trim(),
          members: [currentUser], columns: DEFAULT_COLUMNS, createdBy: currentUser, createdAt: Date.now(),
        },
      },
    }));
    setShowNewProject(false);
    setNewProjectForm({ name: "", description: "" });
    setSelectedProjectId(id);
  };

  const inviteMember = async (e) => {
    e.preventDefault();
    setInviteError("");
    const uname = inviteName.trim().toLowerCase();
    const latest = await fetchLatest();
    if (!latest.users[uname]) { setInviteError("No account with that username."); return; }
    const proj = latest.projects[selectedProjectId];
    if (proj.members.includes(uname)) { setInviteError("Already a member."); return; }
    let next = { ...latest, projects: { ...latest.projects, [selectedProjectId]: { ...proj, members: [...proj.members, uname] } } };
    next = notify(next, uname, `${currentUser} added you to "${proj.name}"`);
    await window.storage.set(DATA_KEY, JSON.stringify(next), true);
    setData(next);
    setInviteName("");
    setShowInvite(false);
  };

  // ---------- task actions ----------
  const createTask = async (e) => {
    e.preventDefault();
    if (!newTaskForm.title.trim()) return;
    const id = genId("task");
    const proj = data.projects[selectedProjectId];
    const task = {
      id, projectId: selectedProjectId, columnId: showNewTask,
      title: newTaskForm.title.trim(), description: newTaskForm.description.trim(),
      assignee: newTaskForm.assignee || null, dueDate: newTaskForm.dueDate || null,
      createdBy: currentUser, createdAt: Date.now(), comments: [],
    };
    let next = await persist((base) => ({ ...base, tasks: { ...base.tasks, [id]: task } }));
    if (task.assignee && task.assignee !== currentUser) {
      next = await persist((base) => notify(base, task.assignee, `${currentUser} assigned you "${task.title}" in ${proj.name}`));
    }
    setShowNewTask(null);
    setNewTaskForm({ title: "", description: "", assignee: "", dueDate: "" });
  };

  const moveTask = async (taskId, dir) => {
    const proj = data.projects[data.tasks[taskId].projectId];
    const cols = proj.columns.map((c) => c.id);
    const idx = cols.indexOf(data.tasks[taskId].columnId);
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= cols.length) return;
    await persist((base) => ({ ...base, tasks: { ...base.tasks, [taskId]: { ...base.tasks[taskId], columnId: cols[newIdx] } } }));
  };

  const updateTaskField = async (taskId, field, value) => {
    const prevTask = data.tasks[taskId];
    let next = await persist((base) => ({ ...base, tasks: { ...base.tasks, [taskId]: { ...base.tasks[taskId], [field]: value } } }));
    if (field === "assignee" && value && value !== currentUser && value !== prevTask.assignee) {
      const proj = next.projects[prevTask.projectId];
      await persist((base) => notify(base, value, `${currentUser} assigned you "${prevTask.title}" in ${proj.name}`));
    }
  };

  const addComment = async (taskId) => {
    if (!commentText.trim()) return;
    const task = data.tasks[taskId];
    const comment = { id: genId("c"), author: currentUser, text: commentText.trim(), createdAt: Date.now() };
    let next = await persist((base) => ({
      ...base,
      tasks: { ...base.tasks, [taskId]: { ...base.tasks[taskId], comments: [...(base.tasks[taskId].comments || []), comment] } },
    }));
    setCommentText("");
    const notifyTarget = task.assignee && task.assignee !== currentUser ? task.assignee : (task.createdBy !== currentUser ? task.createdBy : null);
    if (notifyTarget) {
      await persist((base) => notify(base, notifyTarget, `${currentUser} commented on "${task.title}"`));
    }
  };

  const markAllRead = async () => {
    await persist((base) => ({
      ...base,
      notifications: { ...base.notifications, [currentUser]: (base.notifications[currentUser] || []).map((n) => ({ ...n, read: true })) },
    }));
  };

  // ---------- derived ----------
  if (loading) {
    return (
      <div style={{ minHeight: 500, display: "flex", alignItems: "center", justifyContent: "center", background: "#EEEAE0", fontFamily: "Inter, sans-serif" }}>
        <Loader2 className="animate-spin" size={22} color="#2F6F63" />
      </div>
    );
  }

  const fontImports = (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');
      .lb-root * { box-sizing: border-box; font-family: 'Inter', sans-serif; }
      .lb-display { font-family: 'Space Grotesk', sans-serif; }
      .lb-mono { font-family: 'JetBrains Mono', monospace; }
      .lb-root ::placeholder { color: #9CA3AF; }
      .lb-scrollbar::-webkit-scrollbar { height: 8px; width: 8px; }
      .lb-scrollbar::-webkit-scrollbar-thumb { background: #D7D1C2; border-radius: 4px; }
      .lb-card { transition: transform .12s ease, box-shadow .12s ease; }
      .lb-card:hover { transform: translateY(-2px); box-shadow: 0 6px 16px rgba(20,24,31,0.12); }
      .lb-btn:focus-visible, .lb-input:focus-visible, .lb-card:focus-visible { outline: 2px solid #2F6F63; outline-offset: 2px; }
    `}</style>
  );

  if (!currentUser) {
    return (
      <div className="lb-root" style={{ minHeight: 600, background: "#14181F", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        {fontImports}
        <div style={{ width: "100%", maxWidth: 380 }}>
          <div style={{ textAlign: "center", marginBottom: 28 }}>
            <div className="lb-display" style={{ color: "#EEEAE0", fontSize: 30, fontWeight: 700, letterSpacing: -0.5 }}>Ledger Board</div>
            <div className="lb-mono" style={{ color: "#6B7280", fontSize: 12, marginTop: 6 }}>// shared workspace for small teams</div>
          </div>
          <div style={{ background: "#1C222C", borderRadius: 10, padding: 28, border: "1px solid #2A313D" }}>
            <div style={{ display: "flex", gap: 4, marginBottom: 20, background: "#14181F", borderRadius: 8, padding: 4 }}>
              {["login", "signup"].map((m) => (
                <button key={m} className="lb-btn" onClick={() => { setAuthMode(m); setAuthError(""); }}
                  style={{ flex: 1, padding: "8px 0", borderRadius: 6, border: "none", cursor: "pointer",
                    background: authMode === m ? "#2F6F63" : "transparent", color: authMode === m ? "#fff" : "#9CA3AF", fontWeight: 600, fontSize: 13 }}>
                  {m === "login" ? "Log in" : "Sign up"}
                </button>
              ))}
            </div>
            <form onSubmit={handleAuth} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {authMode === "signup" && (
                <input className="lb-input" placeholder="Display name" value={authForm.displayName}
                  onChange={(e) => setAuthForm({ ...authForm, displayName: e.target.value })}
                  style={inputStyle} />
              )}
              <input className="lb-input" placeholder="Username" value={authForm.username}
                onChange={(e) => setAuthForm({ ...authForm, username: e.target.value })} style={inputStyle} />
              <input className="lb-input" type="password" placeholder="Password" value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} style={inputStyle} />
              {authError && <div style={{ color: "#E08585", fontSize: 12.5 }}>{authError}</div>}
              <button className="lb-btn" type="submit" style={{ ...primaryBtn, marginTop: 4 }}>
                {authMode === "login" ? "Log in" : "Create account"}
              </button>
            </form>
          </div>
          <div className="lb-mono" style={{ color: "#4B5563", fontSize: 11, textAlign: "center", marginTop: 16, lineHeight: 1.6 }}>
            Demo auth — data is stored in plain form and shared with everyone using this board. Don't use a real password.
          </div>
        </div>
      </div>
    );
  }

  const myProjects = Object.values(data.projects).filter((p) => p.members.includes(currentUser)).sort((a, b) => b.createdAt - a.createdAt);
  const project = selectedProjectId ? data.projects[selectedProjectId] : null;
  const projectTasks = project ? Object.values(data.tasks).filter((t) => t.projectId === project.id) : [];
  const myNotifs = data.notifications[currentUser] || [];
  const unreadCount = myNotifs.filter((n) => !n.read).length;
  const openTask = openTaskId ? data.tasks[openTaskId] : null;

  return (
    <div className="lb-root" style={{ minHeight: 640, background: "#EEEAE0", display: "flex", fontSize: 14, color: "#1B1F27" }}>
      {fontImports}

      {/* Sidebar */}
      <div style={{ width: 240, background: "#14181F", color: "#EEEAE0", display: "flex", flexDirection: "column", flexShrink: 0 }}>
        <div style={{ padding: "20px 18px 16px", borderBottom: "1px solid #262D38" }}>
          <div className="lb-display" style={{ fontSize: 19, fontWeight: 700 }}>Ledger Board</div>
        </div>
        <div style={{ padding: "16px 12px", flex: 1, overflowY: "auto" }} className="lb-scrollbar">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 6px 8px" }}>
            <span className="lb-mono" style={{ fontSize: 11, color: "#6B7280", textTransform: "uppercase", letterSpacing: 1 }}>Projects</span>
            <button className="lb-btn" onClick={() => setShowNewProject(true)} title="New project"
              style={{ background: "none", border: "none", color: "#EEEAE0", cursor: "pointer", padding: 4, display: "flex" }}>
              <Plus size={16} />
            </button>
          </div>
          {myProjects.length === 0 && <div style={{ padding: "10px 6px", color: "#6B7280", fontSize: 12.5 }}>No projects yet. Create one to get started.</div>}
          {myProjects.map((p) => (
            <button key={p.id} className="lb-btn" onClick={() => setSelectedProjectId(p.id)}
              style={{
                width: "100%", textAlign: "left", padding: "9px 10px", borderRadius: 7, border: "none", cursor: "pointer",
                background: selectedProjectId === p.id ? "#2F6F63" : "transparent", color: selectedProjectId === p.id ? "#fff" : "#D1D5DB",
                marginBottom: 3, fontSize: 13.5, fontWeight: 500, display: "flex", alignItems: "center", gap: 8,
              }}>
              <LayoutGrid size={14} style={{ flexShrink: 0, opacity: 0.8 }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
            </button>
          ))}
        </div>
        <div style={{ padding: 14, borderTop: "1px solid #262D38", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 28, height: 28, borderRadius: "50%", background: colorFor(currentUser), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#fff", flexShrink: 0 }}>
            {initials(data.users[currentUser]?.displayName || currentUser)}
          </div>
          <div style={{ flex: 1, overflow: "hidden" }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{data.users[currentUser]?.displayName || currentUser}</div>
          </div>
          <button className="lb-btn" onClick={logout} title="Log out" style={{ background: "none", border: "none", color: "#9CA3AF", cursor: "pointer", display: "flex" }}>
            <LogOut size={15} />
          </button>
        </div>
      </div>

      {/* Main */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        {/* Topbar */}
        <div style={{ height: 58, borderBottom: "1px solid #DDD6C4", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 22px", background: "#F5F2EA", flexShrink: 0 }}>
          <div className="lb-display" style={{ fontSize: 16, fontWeight: 600 }}>{project ? project.name : "Select a project"}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {project && (
              <button className="lb-btn" onClick={() => setShowInvite(true)} style={ghostBtnSmall}>
                <UserPlus size={14} /> Invite
              </button>
            )}
            <div style={{ position: "relative" }}>
              <button className="lb-btn" onClick={() => { setShowNotifs((s) => !s); if (!showNotifs) markAllRead(); }}
                style={{ background: "none", border: "none", cursor: "pointer", position: "relative", display: "flex", padding: 4 }}>
                <Bell size={19} color="#1B1F27" />
                {unreadCount > 0 && <span style={{ position: "absolute", top: -2, right: -2, background: "#C4553F", color: "#fff", borderRadius: "50%", width: 15, height: 15, fontSize: 9.5, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>{unreadCount}</span>}
              </button>
              {showNotifs && (
                <div style={{ position: "absolute", right: 0, top: 32, width: 300, background: "#fff", borderRadius: 8, boxShadow: "0 10px 30px rgba(20,24,31,0.18)", border: "1px solid #E5E0D2", zIndex: 20, maxHeight: 360, overflowY: "auto" }} className="lb-scrollbar">
                  <div style={{ padding: "10px 14px", borderBottom: "1px solid #F0ECE0", fontWeight: 600, fontSize: 12.5 }}>Notifications</div>
                  {myNotifs.length === 0 && <div style={{ padding: 16, color: "#9CA3AF", fontSize: 12.5 }}>Nothing yet.</div>}
                  {myNotifs.map((n) => (
                    <div key={n.id} style={{ padding: "10px 14px", borderBottom: "1px solid #F5F2EA", fontSize: 12.5, lineHeight: 1.4 }}>
                      <div>{n.message}</div>
                      <div className="lb-mono" style={{ color: "#9CA3AF", fontSize: 10.5, marginTop: 3 }}>{timeAgo(n.createdAt)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Board */}
        <div style={{ flex: 1, overflow: "auto", padding: "20px 22px" }} className="lb-scrollbar">
          {!project && (
            <div style={{ color: "#9CA3AF", fontSize: 13.5, marginTop: 60, textAlign: "center" }}>
              Pick a project on the left, or create a new one to start assigning work.
            </div>
          )}
          {project && (
            <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
              {project.columns.map((col) => {
                const colTasks = projectTasks.filter((t) => t.columnId === col.id).sort((a, b) => b.createdAt - a.createdAt);
                return (
                  <div key={col.id} style={{ width: 272, flexShrink: 0, background: "#F5F2EA", borderRadius: 10, border: "1px solid #E5E0D2" }}>
                    <div style={{ padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span className="lb-mono" style={{ fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.6, color: "#4B5563" }}>{col.name} · {colTasks.length}</span>
                      <button className="lb-btn" onClick={() => setShowNewTask(col.id)} style={{ background: "none", border: "none", cursor: "pointer", color: "#6B7280", display: "flex" }}>
                        <Plus size={15} />
                      </button>
                    </div>
                    <div style={{ padding: "0 10px 10px", display: "flex", flexDirection: "column", gap: 8 }}>
                      {colTasks.map((t) => (
                        <div key={t.id} className="lb-card" tabIndex={0} onClick={() => setOpenTaskId(t.id)}
                          style={{ background: "#fff", borderRadius: 8, padding: "11px 12px", cursor: "pointer", borderLeft: `3px solid ${colorFor(col.id)}`, boxShadow: "0 1px 3px rgba(20,24,31,0.06)" }}>
                          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, lineHeight: 1.3 }}>{t.title}</div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              {t.dueDate && <span className="lb-mono" style={{ fontSize: 10.5, color: "#9CA3AF", display: "flex", alignItems: "center", gap: 3 }}><Calendar size={10} />{t.dueDate}</span>}
                              {t.comments?.length > 0 && <span style={{ fontSize: 10.5, color: "#9CA3AF", display: "flex", alignItems: "center", gap: 3 }}><MessageSquare size={10} />{t.comments.length}</span>}
                            </div>
                            {t.assignee && (
                              <div title={t.assignee} style={{ width: 20, height: 20, borderRadius: "50%", background: colorFor(t.assignee), color: "#fff", fontSize: 9, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                                {initials(data.users[t.assignee]?.displayName || t.assignee)}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                      {colTasks.length === 0 && <div style={{ fontSize: 11.5, color: "#B8B2A0", padding: "6px 2px" }}>No cards here.</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* New project modal */}
      {showNewProject && (
        <Modal onClose={() => setShowNewProject(false)} title="New project">
          <form onSubmit={createProject} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input className="lb-input" autoFocus placeholder="Project name" value={newProjectForm.name}
              onChange={(e) => setNewProjectForm({ ...newProjectForm, name: e.target.value })} style={inputStyleLight} />
            <textarea className="lb-input" placeholder="What is this project about? (optional)" value={newProjectForm.description}
              onChange={(e) => setNewProjectForm({ ...newProjectForm, description: e.target.value })} rows={3} style={{ ...inputStyleLight, resize: "vertical" }} />
            <button className="lb-btn" type="submit" style={primaryBtn}>Create project</button>
          </form>
        </Modal>
      )}

      {/* Invite modal */}
      {showInvite && project && (
        <Modal onClose={() => { setShowInvite(false); setInviteError(""); }} title={`Invite to ${project.name}`}>
          <form onSubmit={inviteMember} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input className="lb-input" autoFocus placeholder="Username" value={inviteName}
              onChange={(e) => setInviteName(e.target.value)} style={inputStyleLight} />
            {inviteError && <div style={{ color: "#C4553F", fontSize: 12.5 }}>{inviteError}</div>}
            <button className="lb-btn" type="submit" style={primaryBtn}>Add member</button>
          </form>
          <div style={{ marginTop: 16 }}>
            <div className="lb-mono" style={{ fontSize: 11, color: "#9CA3AF", marginBottom: 8, textTransform: "uppercase" }}>Current members</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {project.members.map((m) => (
                <div key={m} style={{ display: "flex", alignItems: "center", gap: 6, background: "#F5F2EA", borderRadius: 20, padding: "4px 10px 4px 4px" }}>
                  <div style={{ width: 20, height: 20, borderRadius: "50%", background: colorFor(m), color: "#fff", fontSize: 9, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{initials(data.users[m]?.displayName || m)}</div>
                  <span style={{ fontSize: 12 }}>{data.users[m]?.displayName || m}</span>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {/* New task modal */}
      {showNewTask && project && (
        <Modal onClose={() => setShowNewTask(null)} title={`New card · ${project.columns.find((c) => c.id === showNewTask)?.name}`}>
          <form onSubmit={createTask} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input className="lb-input" autoFocus placeholder="Title" value={newTaskForm.title}
              onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })} style={inputStyleLight} />
            <textarea className="lb-input" placeholder="Description (optional)" value={newTaskForm.description}
              onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })} rows={3} style={{ ...inputStyleLight, resize: "vertical" }} />
            <div style={{ display: "flex", gap: 10 }}>
              <select className="lb-input" value={newTaskForm.assignee} onChange={(e) => setNewTaskForm({ ...newTaskForm, assignee: e.target.value })} style={{ ...inputStyleLight, flex: 1 }}>
                <option value="">Unassigned</option>
                {project.members.map((m) => <option key={m} value={m}>{data.users[m]?.displayName || m}</option>)}
              </select>
              <input className="lb-input" type="date" value={newTaskForm.dueDate} onChange={(e) => setNewTaskForm({ ...newTaskForm, dueDate: e.target.value })} style={{ ...inputStyleLight, flex: 1 }} />
            </div>
            <button className="lb-btn" type="submit" style={primaryBtn}>Add card</button>
          </form>
        </Modal>
      )}

      {/* Task detail modal */}
      {openTask && project && (
        <Modal onClose={() => setOpenTaskId(null)} title="" wide>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <input className="lb-display" value={openTask.title} onChange={(e) => updateTaskField(openTask.id, "title", e.target.value)}
              style={{ border: "none", fontSize: 19, fontWeight: 600, outline: "none", background: "transparent" }} />
            <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
              <Field label="Status">
                <select className="lb-input" value={openTask.columnId} onChange={(e) => updateTaskField(openTask.id, "columnId", e.target.value)} style={inputStyleLight}>
                  {project.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Assignee">
                <select className="lb-input" value={openTask.assignee || ""} onChange={(e) => updateTaskField(openTask.id, "assignee", e.target.value || null)} style={inputStyleLight}>
                  <option value="">Unassigned</option>
                  {project.members.map((m) => <option key={m} value={m}>{data.users[m]?.displayName || m}</option>)}
                </select>
              </Field>
              <Field label="Due">
                <input className="lb-input" type="date" value={openTask.dueDate || ""} onChange={(e) => updateTaskField(openTask.id, "dueDate", e.target.value)} style={inputStyleLight} />
              </Field>
            </div>
            <div>
              <div className="lb-mono" style={{ fontSize: 11, color: "#9CA3AF", marginBottom: 6, textTransform: "uppercase" }}>Description</div>
              <textarea className="lb-input" value={openTask.description || ""} onChange={(e) => updateTaskField(openTask.id, "description", e.target.value)}
                rows={3} placeholder="Add a description..." style={{ ...inputStyleLight, resize: "vertical", width: "100%" }} />
            </div>
            <div>
              <div className="lb-mono" style={{ fontSize: 11, color: "#9CA3AF", marginBottom: 8, textTransform: "uppercase" }}>Comments</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 220, overflowY: "auto", marginBottom: 10 }} className="lb-scrollbar">
                {(openTask.comments || []).length === 0 && <div style={{ color: "#B8B2A0", fontSize: 12.5 }}>No comments yet.</div>}
                {(openTask.comments || []).map((c) => (
                  <div key={c.id} style={{ display: "flex", gap: 8 }}>
                    <div style={{ width: 22, height: 22, borderRadius: "50%", background: colorFor(c.author), color: "#fff", fontSize: 9.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{initials(data.users[c.author]?.displayName || c.author)}</div>
                    <div>
                      <div style={{ fontSize: 12.5 }}><b>{data.users[c.author]?.displayName || c.author}</b> <span className="lb-mono" style={{ color: "#B8B2A0", fontSize: 10.5 }}>{timeAgo(c.createdAt)}</span></div>
                      <div style={{ fontSize: 13, marginTop: 2, lineHeight: 1.4 }}>{c.text}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="lb-input" placeholder="Write a comment..." value={commentText} onChange={(e) => setCommentText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") addComment(openTask.id); }} style={{ ...inputStyleLight, flex: 1 }} />
                <button className="lb-btn" onClick={() => addComment(openTask.id)} style={{ ...primaryBtn, width: "auto", padding: "0 16px" }}>Post</button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <div className="lb-mono" style={{ fontSize: 10.5, color: "#9CA3AF", marginBottom: 5, textTransform: "uppercase" }}>{label}</div>
      {children}
    </div>
  );
}

function Modal({ title, children, onClose, wide }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,24,31,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 12, padding: 24, width: "100%", maxWidth: wide ? 520 : 380, maxHeight: "85vh", overflowY: "auto" }} className="lb-scrollbar">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: title ? 18 : 6 }}>
          {title && <div className="lb-display" style={{ fontSize: 16, fontWeight: 600 }}>{title}</div>}
          <button className="lb-btn" onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#9CA3AF", marginLeft: "auto", display: "flex" }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputStyle = { background: "#14181F", border: "1px solid #2A313D", borderRadius: 7, padding: "10px 12px", color: "#EEEAE0", fontSize: 13.5, outline: "none" };
const inputStyleLight = { background: "#F5F2EA", border: "1px solid #E5E0D2", borderRadius: 7, padding: "9px 11px", color: "#1B1F27", fontSize: 13.5, outline: "none" };
const primaryBtn = { background: "#2F6F63", color: "#fff", border: "none", borderRadius: 7, padding: "10px 0", fontWeight: 600, fontSize: 13.5, cursor: "pointer", width: "100%" };
const ghostBtnSmall = { display: "flex", alignItems: "center", gap: 6, background: "#fff", border: "1px solid #E5E0D2", borderRadius: 7, padding: "6px 12px", fontSize: 12.5, fontWeight: 500, cursor: "pointer", color: "#1B1F27" };
