import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  Bell,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  FileClock,
  LayoutDashboard,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { api } from "./api";
import { type AuditEvent, type Candidate, type CandidateFields, type Reminder, type Role, type Stage, stages, type User } from "./types";

type View = "pipeline" | "reminders" | "activity" | "team";
type CandidateDraft = Omit<CandidateFields, "stage"> & { stage: Stage };

const blankCandidate: CandidateDraft = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  job_title: "",
  company: "",
  location: "",
  notes: "",
  stage: "applied",
};

const stageNames: Record<Stage, string> = {
  applied: "Applied",
  screening: "Screening",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
};

function prettyDate(value: string, includeTime = false): string {
  const date = new Date(value);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    ...(includeTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(date);
}

function initials(candidate: Candidate): string {
  return `${candidate.first_name.charAt(0)}${candidate.last_name.charAt(0)}`.toUpperCase();
}

function displayName(candidate: Candidate): string {
  return `${candidate.first_name} ${candidate.last_name}`;
}

function isWriter(role: Role): boolean {
  return role === "admin" || role === "recruiter";
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [booting, setBooting] = useState(true);

  const loadSession = useCallback(async () => {
    const token = localStorage.getItem("crm-token");
    if (!token) {
      try {
        const status = await api<{ initialized: boolean }>("/auth/status");
        setInitialized(status.initialized);
      } catch {
        setInitialized(false);
      }
      setBooting(false);
      return;
    }
    try {
      const current = await api<User>("/auth/me");
      setUser(current);
      setInitialized(true);
    } catch {
      localStorage.removeItem("crm-token");
      setUser(null);
      try {
        const status = await api<{ initialized: boolean }>("/auth/status");
        setInitialized(status.initialized);
      } catch {
        setInitialized(false);
      }
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
    const unauthorized = () => setUser(null);
    window.addEventListener("crm:unauthorized", unauthorized);
    return () => window.removeEventListener("crm:unauthorized", unauthorized);
  }, [loadSession]);

  const onAuthenticated = (nextUser: User, token: string) => {
    localStorage.setItem("crm-token", token);
    setUser(nextUser);
    setInitialized(true);
  };

  if (booting) return <div className="app-loading"><span className="brand-mark"><Sparkles size={18} /></span>Preparing your workspace…</div>;
  if (!user) return <AuthScreen initialized={initialized ?? false} onAuthenticated={onAuthenticated} />;
  return <Workspace user={user} onLogout={() => { localStorage.removeItem("crm-token"); setUser(null); }} />;
}

function AuthScreen({ initialized, onAuthenticated }: { initialized: boolean; onAuthenticated: (user: User, token: string) => void }) {
  const [isSetup, setIsSetup] = useState(!initialized);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => setIsSetup(!initialized), [initialized]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await api<{ access_token: string; user: User }>(
        isSetup ? "/auth/bootstrap" : "/auth/login",
        { method: "POST", body: JSON.stringify({ username, password }) },
      );
      onAuthenticated(response.user, response.access_token);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-decoration decor-one" />
      <div className="auth-decoration decor-two" />
      <section className="auth-card">
        <div className="auth-brand"><span className="brand-mark"><Sparkles size={19} /></span><span>peopleflow</span></div>
        <div className="auth-eyebrow">{isSetup ? "YOUR RECRUITING, IN FOCUS" : "WELCOME BACK"}</div>
        <h1>{isSetup ? "Build your hiring rhythm." : "Good to see you."}</h1>
        <p className="auth-copy">{isSetup ? "A clear, thoughtful space to find the people who will shape what’s next." : "Sign in to pick up where your team left off."}</p>
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="username">Username</label>
          <input id="username" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" placeholder="Your name or team handle" minLength={2} maxLength={80} required />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isSetup ? "new-password" : "current-password"} placeholder="At least 10 characters" minLength={10} maxLength={256} required />
          {error && <div className="error-banner" role="alert">{error}</div>}
          <button className="button button-primary auth-submit" disabled={loading}>{loading ? "One moment…" : isSetup ? "Create your workspace" : "Sign in"}<ArrowRight size={16} /></button>
        </form>
        <p className="auth-footnote"><ShieldCheck size={14} /> Your team’s candidate data stays in your workspace.</p>
        {!initialized && !isSetup && <p className="auth-footnote">The first user becomes your workspace administrator.</p>}
      </section>
      <div className="auth-caption">A little more human, a lot more organized.</div>
    </main>
  );
}

function Workspace({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [view, setView] = useState<View>("pipeline");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [candidateDialog, setCandidateDialog] = useState<Candidate | "new" | null>(null);
  const [reminderDialog, setReminderDialog] = useState(false);
  const [userDialog, setUserDialog] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const canWrite = isWriter(user.role);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextCandidates, nextReminders] = await Promise.all([
        api<Candidate[]>("/candidates"),
        api<Reminder[]>("/reminders"),
      ]);
      setCandidates(nextCandidates);
      setReminders(nextReminders);
      if (user.role !== "viewer") setAuditEvents(await api<AuditEvent[]>("/audit?limit=100"));
      if (user.role === "admin") setUsers(await api<User[]>("/users"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your workspace.");
    } finally {
      setLoading(false);
    }
  }, [user.role]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visibleCandidates = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return candidates.filter((candidate) => {
      const matchesSearch = !term || [
        candidate.first_name, candidate.last_name, candidate.email,
        candidate.job_title, candidate.company, candidate.location,
      ].some((value) => value.toLocaleLowerCase().includes(term));
      return matchesSearch && (!stageFilter || candidate.stage === stageFilter);
    });
  }, [candidates, search, stageFilter]);

  const counts = useMemo(() => {
    const result = Object.fromEntries(stages.map((stage) => [stage, 0])) as Record<Stage, number>;
    candidates.forEach((candidate) => { result[candidate.stage] += 1; });
    return result;
  }, [candidates]);

  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const activeCandidates = candidates.filter((candidate) => !["hired", "rejected"].includes(candidate.stage)).length;
  const overdueReminders = reminders.filter((reminder) => new Date(reminder.due_at) < new Date()).length;

  async function updateStage(candidate: Candidate, stage: Stage) {
    try {
      await api<Candidate>(`/candidates/${candidate.id}`, { method: "PATCH", body: JSON.stringify({ stage }) });
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the candidate.");
    }
  }

  const navItems: { id: View; label: string; icon: typeof LayoutDashboard; count?: number }[] = [
    { id: "pipeline", label: "Pipeline", icon: LayoutDashboard, count: total },
    { id: "reminders", label: "Reminders", icon: Bell, count: reminders.length || undefined },
    ...(user.role !== "viewer" ? [{ id: "activity" as const, label: "Activity log", icon: FileClock }] : []),
    ...(user.role === "admin" ? [{ id: "team" as const, label: "Team & access", icon: ShieldCheck }] : []),
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="sidebar-brand" href="#" aria-label="Peopleflow home" onClick={(event) => { event.preventDefault(); setView("pipeline"); }}>
          <span className="brand-mark"><Sparkles size={18} /></span><span>peopleflow</span>
        </a>
        <div className="workspace-switch"><span className="workspace-avatar">S</span><span className="workspace-meta"><strong>Studio North</strong><small>Recruiting team</small></span><ChevronDown size={15} /></div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon, count }) => (
            <button key={id} className={`nav-link ${view === id ? "active" : ""}`} onClick={() => setView(id)}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>{count !== undefined && <span className="nav-count">{count}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip"><span className="tip-icon"><Sparkles size={14} /></span><strong>Small steps, great hires.</strong><p>A good candidate experience starts with a thoughtful follow-up.</p><button onClick={() => setView("reminders")}>View reminders <ArrowRight size={13} /></button></div>
          <div className="user-menu"><span className="user-avatar">{user.username.slice(0, 1).toUpperCase()}</span><span className="user-meta"><strong>{user.username}</strong><small>{user.role}</small></span><button className="icon-button logout-button" title="Sign out" onClick={onLogout}><LogOut size={16} /></button></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumbs"><span>Studio North</span><span className="crumb-slash">/</span><strong>{navItems.find((item) => item.id === view)?.label}</strong></div>
          <div className="topbar-actions"><div className="today-label"><span className="online-dot" /> All systems looking good</div><button className="icon-button help-button" aria-label="Help"><CircleHelp size={18} /></button><span className="top-avatar">{user.username.slice(0, 1).toUpperCase()}</span></div>
        </header>

        <div className="page-wrap">
          {error && <div className="error-banner global-error" role="alert"><span>{error}</span><button className="icon-button" onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
          {view === "pipeline" && <PipelineView candidates={visibleCandidates} counts={counts} total={total} activeCandidates={activeCandidates} remindersCount={reminders.length} overdueCount={overdueReminders} search={search} setSearch={setSearch} stageFilter={stageFilter} setStageFilter={setStageFilter} loading={loading} canWrite={canWrite} onOpenCandidate={setCandidateDialog} onStageChange={updateStage} onNewCandidate={() => setCandidateDialog("new")} />}
          {view === "reminders" && <RemindersView reminders={reminders} candidates={candidates} canWrite={canWrite} onCreate={() => setReminderDialog(true)} onChanged={refresh} />}
          {view === "activity" && <ActivityView events={auditEvents} candidates={candidates} />}
          {view === "team" && <TeamView users={users} onCreate={() => setUserDialog(true)} />}
        </div>
      </main>

      {candidateDialog && <CandidateModal candidate={candidateDialog === "new" ? null : candidateDialog} onClose={() => setCandidateDialog(null)} onSaved={refresh} />}
      {reminderDialog && <ReminderModal candidates={candidates} onClose={() => setReminderDialog(false)} onSaved={refresh} />}
      {userDialog && <UserModal onClose={() => setUserDialog(false)} onSaved={refresh} />}
    </div>
  );
}

function PipelineView(props: {
  candidates: Candidate[]; counts: Record<Stage, number>; total: number; activeCandidates: number; remindersCount: number; overdueCount: number;
  search: string; setSearch: (value: string) => void; stageFilter: string; setStageFilter: (value: string) => void; loading: boolean; canWrite: boolean;
  onOpenCandidate: (candidate: Candidate) => void; onStageChange: (candidate: Candidate, stage: Stage) => void; onNewCandidate: () => void;
}) {
  const { candidates, counts, total, activeCandidates, remindersCount, overdueCount, search, setSearch, stageFilter, setStageFilter, loading, canWrite, onOpenCandidate, onStageChange, onNewCandidate } = props;
  return (
    <>
      <div className="page-heading">
        <div><div className="eyebrow"><span className="eyebrow-mark"><Sparkles size={12} /></span> HIRING OVERVIEW</div><h1>Your people, in progress.</h1><p>A little clarity for every next step.</p></div>
        {canWrite && <button className="button button-primary" onClick={onNewCandidate}><Plus size={16} /> Add candidate</button>}
      </div>
      <section className="stats-grid" aria-label="Hiring overview">
        <StatCard label="Total candidates" value={total} icon={<Users size={17} />} detail="Across your pipeline" tone="sage" />
        <StatCard label="In progress" value={activeCandidates} icon={<Activity size={17} />} detail={total ? `${Math.round(activeCandidates / total * 100)}% of your pipeline` : "Ready for your first one"} tone="lavender" />
        <StatCard label="Follow-ups" value={remindersCount} icon={<Bell size={17} />} detail={overdueCount ? `${overdueCount} need your attention` : "You’re all caught up"} tone="peach" alert={overdueCount > 0} />
        <StatCard label="Offers & hires" value={counts.offer + counts.hired} icon={<BriefcaseBusiness size={17} />} detail={`${counts.offer} offer${counts.offer === 1 ? "" : "s"} · ${counts.hired} hired`} tone="blue" />
      </section>
      <section className="pipeline-section">
        <div className="section-heading">
          <div><h2>Hiring pipeline <span className="heading-count">{total}</span></h2><p>Every conversation, moving forward.</p></div>
          <div className="pipeline-tools">
            <label className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search candidates" aria-label="Search candidates" /><kbd>⌘ K</kbd></label>
            <label className="filter-box"><span className="sr-only">Filter by stage</span><select value={stageFilter} onChange={(event) => setStageFilter(event.target.value)}><option value="">All stages</option>{stages.map((stage) => <option key={stage} value={stage}>{stageNames[stage]}</option>)}</select><ChevronDown size={14} /></label>
          </div>
        </div>
        {loading ? <div className="empty-state"><span className="spinner" /> Finding your people…</div> : (
          <div className="pipeline-board">
            {stages.map((stage) => {
              const stageCandidates = candidates.filter((candidate) => candidate.stage === stage);
              return (
                <section className={`pipeline-column column-${stage}`} key={stage} aria-label={`${stageNames[stage]} candidates`}>
                  <div className="column-heading"><span className={`stage-indicator indicator-${stage}`} /><h3>{stageNames[stage]}</h3><span className="column-count">{counts[stage]}</span></div>
                  <div className="column-cards">
                    {stageCandidates.map((candidate) => (
                      <article key={candidate.id} className="candidate-card">
                        <button className="candidate-open" onClick={() => onOpenCandidate(candidate)} aria-label={`View ${displayName(candidate)}`}>
                          <span className={`candidate-avatar avatar-${stage}`}>{initials(candidate)}</span><span className="candidate-main"><strong>{displayName(candidate)}</strong><small>{candidate.job_title || "Role not specified"}</small></span><ArrowDownRight className="card-arrow" size={15} />
                        </button>
                        <div className="candidate-company"><span>{candidate.company || "Independent"}</span><span className="candidate-location">{candidate.location || "Location not set"}</span></div>
                        <div className="candidate-card-footer"><span>Added {prettyDate(candidate.created_at)}</span>{canWrite && <label className="stage-select-wrap"><span className="sr-only">Move {displayName(candidate)} to stage</span><select value={candidate.stage} onChange={(event) => onStageChange(candidate, event.target.value as Stage)} aria-label={`Move ${displayName(candidate)} to stage`}>{stages.map((option) => <option key={option} value={option}>{stageNames[option]}</option>)}</select><ChevronDown size={12} /></label>}</div>
                      </article>
                    ))}
                    {!stageCandidates.length && <div className="column-empty">{stageFilter && stageFilter !== stage ? "Filtered out" : "A new chapter starts here."}</div>}
                    {canWrite && !stageFilter && <button className="add-to-column" onClick={onNewCandidate}><Plus size={14} /> Add a candidate</button>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </section>
      <div className="pipeline-footer"><span><span className="tiny-dot" /> Updated just now</span><span>Keep the conversation moving <ArrowRight size={13} /></span></div>
    </>
  );
}

function StatCard({ label, value, icon, detail, tone, alert = false }: { label: string; value: number; icon: ReactNode; detail: string; tone: string; alert?: boolean }) {
  return <article className={`stat-card stat-${tone}`}><div className="stat-top"><span>{label}</span><span className="stat-icon">{icon}</span></div><div className="stat-value">{value.toString().padStart(2, "0")}</div><div className={`stat-detail ${alert ? "detail-alert" : ""}`}>{alert && <span className="alert-dot" />}{detail}</div></article>;
}

function CandidateModal({ candidate, onClose, onSaved }: { candidate: Candidate | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<CandidateDraft>(candidate ? {
    first_name: candidate.first_name, last_name: candidate.last_name, email: candidate.email, phone: candidate.phone ?? "",
    job_title: candidate.job_title, company: candidate.company, location: candidate.location, notes: candidate.notes, stage: candidate.stage,
  } : blankCandidate);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const editing = Boolean(candidate);

  function field<K extends keyof CandidateDraft>(key: K, value: CandidateDraft[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api<Candidate>(editing ? `/candidates/${candidate!.id}` : "/candidates", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(form),
      });
      await onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this candidate.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} title={editing ? "Candidate profile" : "A new connection"} subtitle={editing ? "Keep the details close, and the next step clear." : "Every great hire begins with a conversation."} wide>
      <form className="modal-form" onSubmit={submit}>
        <div className="form-section-label">THE PERSON</div>
        <div className="form-grid two-col">
          <FormField label="First name" required><input value={form.first_name} onChange={(event) => field("first_name", event.target.value)} required maxLength={100} /></FormField>
          <FormField label="Last name" required><input value={form.last_name} onChange={(event) => field("last_name", event.target.value)} required maxLength={100} /></FormField>
          <FormField label="Email address" required><input type="email" value={form.email} onChange={(event) => field("email", event.target.value)} required maxLength={254} /></FormField>
          <FormField label="Phone"><input type="tel" value={form.phone} onChange={(event) => field("phone", event.target.value)} maxLength={40} /></FormField>
        </div>
        <div className="form-section-label form-section-spaced">THE OPPORTUNITY</div>
        <div className="form-grid two-col">
          <FormField label="Current role"><input value={form.job_title} onChange={(event) => field("job_title", event.target.value)} maxLength={160} /></FormField>
          <FormField label="Company"><input value={form.company} onChange={(event) => field("company", event.target.value)} maxLength={160} /></FormField>
          <FormField label="Location"><input value={form.location} onChange={(event) => field("location", event.target.value)} maxLength={160} /></FormField>
          <FormField label="Pipeline stage"><select value={form.stage} onChange={(event) => field("stage", event.target.value as Stage)}>{stages.map((stage) => <option key={stage} value={stage}>{stageNames[stage]}</option>)}</select></FormField>
        </div>
        <FormField label="Notes"><textarea value={form.notes} onChange={(event) => field("notes", event.target.value)} rows={3} maxLength={10000} placeholder="What should the team remember?" /></FormField>
        {error && <div className="error-banner" role="alert">{error}</div>}
        <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Add to pipeline"}<ArrowRight size={15} /></button></div>
      </form>
    </Modal>
  );
}

function RemindersView({ reminders, candidates, canWrite, onCreate, onChanged }: { reminders: Reminder[]; candidates: Candidate[]; canWrite: boolean; onCreate: () => void; onChanged: () => Promise<void> }) {
  const [showCompleted, setShowCompleted] = useState(false);
  const [completed, setCompleted] = useState<Reminder[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (showCompleted) void api<Reminder[]>("/reminders?include_completed=true").then(setCompleted).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load completed reminders."));
  }, [showCompleted]);

  const visible = showCompleted ? completed : reminders;
  const candidateMap = new Map(candidates.map((candidate) => [candidate.id, candidate]));

  async function toggle(reminder: Reminder) {
    try {
      await api<Reminder>(`/reminders/${reminder.id}`, { method: "PATCH", body: JSON.stringify({ completed: !reminder.completed }) });
      setError("");
      await onChanged();
      if (showCompleted) setCompleted(await api<Reminder[]>("/reminders?include_completed=true"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this reminder.");
    }
  }

  return (
    <>
      <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-mark"><Bell size={12} /></span> THE NEXT LITTLE THING</div><h1>Follow-through feels good.</h1><p>Gentle nudges for the people who matter.</p></div>{canWrite && <button className="button button-primary" onClick={onCreate}><Plus size={16} /> Add reminder</button>}</div>
      <div className="reminder-toolbar"><div className="reminder-overview"><div className="reminder-overview-icon"><Clock3 size={18} /></div><div><strong>{reminders.length ? `${reminders.length} ${reminders.length === 1 ? "follow-up" : "follow-ups"} on your list` : "A clear day ahead"}</strong><span>{reminders.length ? "A thoughtful touch goes a long way." : "Add a reminder to make your next conversation count."}</span></div></div><button className="text-button" onClick={() => setShowCompleted((current) => !current)}>{showCompleted ? "Show upcoming" : "View completed"} <ArrowRight size={14} /></button></div>
      {error && <div className="error-banner global-error" role="alert">{error}</div>}
      <section className="reminders-list">
        {!visible.length ? <div className="empty-state roomy"><span className="empty-illustration"><Bell size={24} /></span><strong>{showCompleted ? "Nothing completed just yet." : "No reminders, no rush."}</strong><span>{showCompleted ? "Finished follow-ups will find their way here." : "When you’re ready, add a gentle nudge to follow up."}</span></div> : visible.map((reminder) => {
          const candidate = candidateMap.get(reminder.candidate_id);
          const overdue = !reminder.completed && new Date(reminder.due_at) < new Date();
          return <article className={`reminder-row ${overdue ? "reminder-overdue" : ""}`} key={reminder.id}>
            {canWrite && <button className={`check-circle ${reminder.completed ? "checked" : ""}`} title={reminder.completed ? "Reopen reminder" : "Mark complete"} onClick={() => void toggle(reminder)}>{reminder.completed && <Check size={13} />}</button>}
            <div className={`reminder-person-avatar avatar-${candidate?.stage ?? "applied"}`}>{candidate ? initials(candidate) : "?"}</div>
            <div className="reminder-description"><strong>{reminder.note}</strong><span>{candidate ? <>{displayName(candidate)} <span className="muted-separator">·</span> {candidate.job_title || candidate.company || "Candidate"}</> : "Candidate"} </span></div>
            <div className={`reminder-due ${overdue ? "due-overdue" : ""}`}><Clock3 size={14} />{overdue ? "Overdue · " : ""}{prettyDate(reminder.due_at, true)}</div>
          </article>;
        })}
      </section>
    </>
  );
}

function ActivityView({ events, candidates }: { events: AuditEvent[]; candidates: Candidate[] }) {
  const candidateMap = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  return (
    <>
      <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-mark"><FileClock size={12} /></span> A THOUGHTFUL PAPER TRAIL</div><h1>Little things, remembered.</h1><p>Recent moments across your recruiting workspace.</p></div></div>
      <section className="activity-panel">
        {!events.length ? <div className="empty-state roomy"><span className="empty-illustration"><Activity size={24} /></span><strong>Your story starts here.</strong><span>Candidate updates and follow-ups will show up as they happen.</span></div> : <div className="activity-list">{events.map((event) => {
          const candidate = event.entity_type === "candidate" ? candidateMap.get(event.entity_id) : undefined;
          return <article className="activity-row" key={event.id}><span className="activity-avatar"><Activity size={15} /></span><div className="activity-copy"><strong>{eventTitle(event.action)}</strong><span>{eventDescription(event, candidate)}</span></div><div className="activity-time">{prettyDate(event.created_at, true)}</div></article>;
        })}</div>}
      </section>
    </>
  );
}

function eventTitle(action: string) {
  const titles: Record<string, string> = {
    "candidate.created": "Candidate added",
    "candidate.updated": "Profile updated",
    "candidate.stage_changed": "Pipeline moved",
    "reminder.created": "Follow-up added",
    "reminder.completed": "Follow-up completed",
    "reminder.reopened": "Follow-up reopened",
    "user.created": "Teammate invited",
  };
  return titles[action] ?? action.replace(/\./g, " ");
}

function eventDescription(event: AuditEvent, candidate?: Candidate) {
  const actor = `by teammate #${event.actor_id}`;
  if (event.action === "candidate.stage_changed") {
    const from = String(event.details.from ?? "").replace(/^./, (letter) => letter.toUpperCase());
    const to = String(event.details.to ?? "").replace(/^./, (letter) => letter.toUpperCase());
    return `${candidate ? displayName(candidate) : `Candidate #${event.entity_id}`} moved from ${from} to ${to} ${actor}.`;
  }
  if (candidate) return `${candidate.first_name} ${candidate.last_name} ${actor}.`;
  if (event.entity_type === "reminder") return `Reminder for candidate #${String(event.details.candidate_id ?? "?")} ${actor}.`;
  if (event.entity_type === "user") return `${String(event.details.username ?? "A teammate")} joined as ${String(event.details.role ?? "teammate")} ${actor}.`;
  return `${event.entity_type} #${event.entity_id} ${actor}.`;
}

function TeamView({ users, onCreate }: { users: User[]; onCreate: () => void }) {
  const descriptions: Record<Role, string> = {
    admin: "Manage people, workspace access, and all recruiting records.",
    recruiter: "Move candidates forward and keep the team in the loop.",
    viewer: "See the pipeline and follow-ups, without changing them.",
  };
  return (
    <>
      <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-mark"><ShieldCheck size={12} /></span> GOOD WORK IS A TEAM SPORT</div><h1>People behind the people.</h1><p>Give every teammate the right kind of access.</p></div><button className="button button-primary" onClick={onCreate}><Plus size={16} /> Add teammate</button></div>
      <div className="team-intro"><span className="team-intro-icon"><Users size={19} /></span><div><strong>{users.length} {users.length === 1 ? "person" : "people"} in your workspace</strong><span>Access is personal, and every change leaves a paper trail.</span></div><ShieldCheck size={19} className="team-secure-icon" /></div>
      <section className="team-list">{users.map((person, index) => <article className="team-row" key={person.id}><span className={`team-avatar team-color-${index % 4}`}>{person.username.slice(0, 1).toUpperCase()}</span><div className="team-person"><strong>{person.username}{person.role === "admin" && <span className="you-badge">ADMIN</span>}</strong><span>Joined {prettyDate(person.created_at)}</span></div><span className={`role-pill role-${person.role}`}>{person.role === "admin" ? "Administrator" : person.role === "recruiter" ? "Recruiter" : "Viewer"}</span><span className="role-description">{descriptions[person.role]}</span></article>)}</section>
    </>
  );
}

function ReminderModal({ candidates, onClose, onSaved }: { candidates: Candidate[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const defaultDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  defaultDate.setMinutes(0, 0, 0);
  const localDefault = new Date(defaultDate.getTime() - defaultDate.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [candidateId, setCandidateId] = useState(candidates[0]?.id.toString() ?? "");
  const [note, setNote] = useState("");
  const [dueAt, setDueAt] = useState(localDefault);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await api<Reminder>("/reminders", {
        method: "POST",
        body: JSON.stringify({ candidate_id: Number(candidateId), note, due_at: new Date(dueAt).toISOString() }),
      });
      await onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this reminder.");
    } finally {
      setSaving(false);
    }
  }

  return <Modal onClose={onClose} title="A thoughtful nudge" subtitle="The right moment can make all the difference.">
    {!candidates.length ? <div className="no-candidates"><p>Add a candidate to your pipeline before setting a follow-up.</p><button className="button button-quiet" onClick={onClose}>Got it</button></div> : <form className="modal-form" onSubmit={submit}>
      <FormField label="For"><select value={candidateId} onChange={(event) => setCandidateId(event.target.value)} required>{candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{displayName(candidate)} — {candidate.job_title || candidate.company || "Candidate"}</option>)}</select></FormField>
      <FormField label="What’s next?"><input value={note} onChange={(event) => setNote(event.target.value)} required maxLength={500} placeholder="Send a note, schedule a call…" /></FormField>
      <FormField label="A good time"><input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} required /></FormField>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Set reminder"}<ArrowRight size={15} /></button></div>
    </form>}
  </Modal>;
}

function UserModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("recruiter");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await api<User>("/users", { method: "POST", body: JSON.stringify({ username, password, role }) });
      await onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this teammate.");
    } finally {
      setSaving(false);
    }
  }
  return <Modal onClose={onClose} title="Bring someone in" subtitle="Everyone gets the access they need, and no more.">
    <form className="modal-form" onSubmit={submit}>
      <FormField label="Username"><input value={username} onChange={(event) => setUsername(event.target.value)} required minLength={2} maxLength={80} autoComplete="off" /></FormField>
      <FormField label="Temporary password"><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={10} maxLength={256} autoComplete="new-password" /><span className="field-hint">At least 10 characters.</span></FormField>
      <FormField label="Role"><select value={role} onChange={(event) => setRole(event.target.value as Role)}><option value="recruiter">Recruiter — manage candidates and follow-ups</option><option value="viewer">Viewer — view-only access</option><option value="admin">Administrator — manage workspace and access</option></select></FormField>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Adding…" : "Add teammate"}<ArrowRight size={15} /></button></div>
    </form>
  </Modal>;
}

function Modal({ children, onClose, title, subtitle, wide = false }: { children: ReactNode; onClose: () => void; title: string; subtitle: string; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className={`modal-card ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="modal-title"><header className="modal-header"><div><h2 id="modal-title">{title}</h2><p>{subtitle}</p></div><button className="icon-button modal-close" onClick={onClose} aria-label="Close"><X size={19} /></button></header>{children}</section></div>;
}

function FormField({ children, label, required = false }: { children: ReactNode; label: string; required?: boolean }) {
  return <label className="form-field"><span>{label}{required && <i> *</i>}</span>{children}</label>;
}

export default App;
