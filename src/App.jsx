import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDownToLine, ArrowDownUp, ArrowUpRight, BadgeCheck, Bell, Check, ChevronDown,
  CircleHelp, CreditCard, Ellipsis, Filter, LayoutDashboard, LoaderCircle, LogOut, Menu, Moon,
  Plus, Radio, Search, ShieldCheck, Smartphone, Sun, UserPlus, Users, X,
} from 'lucide-react';

const money = (value) => new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 }).format(value || 0);
const formatDate = (value) => value ? new Date(
  value.includes('T') ? value : `${value.replace(' ', 'T')}Z`,
).toLocaleString('en-KE', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
}) : '—';

async function api(url, options) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

const baseNavItems = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'members', label: 'Members & cards', icon: Users },
  { key: 'transactions', label: 'Transactions', icon: ArrowDownUp },
];

function StatusBadge({ status }) {
  const styles = {
    Paid: 'status-paid', Pending: 'status-pending', Failed: 'status-failed',
    Unregistered: 'status-unregistered',
  };
  return <span className={`status-badge ${styles[status] || styles.Pending}`}>
    {status === 'Pending' && <span className="pending-dot" />}
    {status === 'Paid' && <Check size={12} strokeWidth={3} />}
    {status === 'Failed' && <X size={12} strokeWidth={3} />}
    {status === 'Unregistered' && <span className="status-dot" />}
    {status === 'Pending' ? 'Pending PIN' : status}
  </span>;
}

function Sidebar({ page, setPage, mobileOpen, closeMobile, user }) {
  const navItems = user.role === 'admin'
    ? [...baseNavItems, { key: 'accounts', label: 'User accounts', icon: UserPlus }]
    : baseNavItems;
  return <>
    {mobileOpen && <button className="mobile-backdrop" onClick={closeMobile} aria-label="Close navigation" />}
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <div className="brand">
        <div className="brand-mark"><Radio size={20} strokeWidth={2.5} /></div>
        <div><strong>tapflow</strong><span>PAYMENTS, MADE SIMPLE</span></div>
        <button className="mobile-close" onClick={closeMobile} aria-label="Close navigation"><X size={20} /></button>
      </div>
      <div className="workspace-switch"><div className="workspace-avatar">K</div><div><b>Karibu Fitness</b><span>Nairobi, Kenya</span></div><ChevronDown size={15} /></div>
      <p className="nav-caption">WORKSPACE</p>
      <nav className="nav-list" aria-label="Main navigation">
        {navItems.map(({ key, label, icon: Icon }) => <button key={key} className={`nav-item ${page === key ? 'nav-active' : ''}`} onClick={() => { setPage(key); closeMobile(); }}>
          <Icon size={18} /><span>{label}</span>{key === 'transactions' && <span className="nav-count">Live</span>}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><b>Need a hand?</b><p>Our team is here to help you get started.</p><button>Visit help center <ArrowUpRight size={13} /></button></div>
        <div className="profile-button"><div className="profile-avatar">{user.display_name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><div><b>{user.display_name}</b><span>{user.role === 'admin' ? 'Administrator' : 'Read-only account'}</span></div></div>
      </div>
    </aside>
  </>;
}

function Header({ page, setMobileOpen, health, user, darkMode, onToggleTheme, onLogout }) {
  const title = [...baseNavItems, { key: 'accounts', label: 'User accounts' }].find((item) => item.key === page)?.label || 'Overview';
  return <header className="topbar">
    <button className="menu-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={21} /></button>
    <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><b>{title}</b></div>
    <div className="topbar-right">
      <span className={`connection ${health?.darajaConfigured ? 'connection-live' : ''}`}><i />{health?.darajaConfigured ? 'Daraja connected' : 'Demo mode'}</span>
      <button className="icon-button theme-toggle" onClick={onToggleTheme} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`} title={`Switch to ${darkMode ? 'light' : 'dark'} mode`}>{darkMode ? <Sun size={18} /> : <Moon size={18} />}</button>
      <button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button>
      <button className="top-avatar user-avatar" title={`Sign out ${user.display_name}`} onClick={onLogout}>{user.display_name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}<LogOut size={12} /></button>
    </div>
  </header>;
}

function StatCard({ label, value, note, icon: Icon, tone }) {
  return <article className="stat-card">
    <div className={`stat-icon ${tone}`}><Icon size={19} strokeWidth={2} /></div>
    <div className="stat-label">{label}<button className="stat-more" aria-label={`More about ${label}`}><Ellipsis size={18} /></button></div>
    <div className="stat-value">{value}</div>
    <div className="stat-note">{note}</div>
  </article>;
}

function TableEmpty({ title, message }) {
  return <div className="table-empty"><div className="empty-icon"><Activity size={20} /></div><b>{title}</b><span>{message}</span></div>;
}

function ActivityTable({ rows, loading, compact = false }) {
  if (loading) return <TableEmpty title="Loading activity…" message="Fetching the latest card taps." />;
  if (!rows.length) return <TableEmpty title="No taps yet" message="Card activity will show up here as soon as someone taps in." />;
  return <div className="table-wrap"><table className="data-table">
    <thead><tr><th>MEMBER</th><th>CARD UID</th><th>AMOUNT</th><th>STATUS</th><th>RECEIPT</th><th>TIME</th></tr></thead>
    <tbody>{rows.slice(0, compact ? 7 : 50).map((row) => <tr key={row.id}>
      <td><div className="member-cell"><div className={`member-avatar avatar-${row.id % 5}`}>{(row.member_name || 'Unknown').split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><div className="member-name"><b>{row.member_name || 'Unregistered card'}</b><span>{row.phone || '—'}</span></div></div></td>
      <td><span className="uid-text">{row.card_uid}</span></td>
      <td><span className="amount-text">{row.amount ? `KES ${money(row.amount)}` : '—'}</span></td>
      <td><StatusBadge status={row.status} /></td>
      <td><span className={row.mpesa_receipt ? 'receipt-text' : 'muted-text'}>{row.mpesa_receipt || '—'}</span></td>
      <td><span className="time-text">{formatDate(row.created_at)}</span></td>
    </tr>)}</tbody>
  </table></div>;
}

function Dashboard({ data, loading, onSimulate, setPage, canManage, displayName }) {
  const stats = data?.stats || {};
  return <div className="page-content">
    <div className="page-heading"><div><div className="eyebrow"><span className="live-dot" /> LIVE OVERVIEW</div><h1>Welcome, {displayName} <span className="wave">✦</span></h1><p>Here's what's happening at your workspace today.</p></div>
      <div className="heading-actions"><button className="button button-outline" onClick={() => setPage('transactions')}><ArrowDownToLine size={16} /> Export report</button>{canManage && <button className="button button-primary" onClick={onSimulate}><Plus size={17} /> Simulate card tap</button>}</div>
    </div>
    <div className="stats-grid">
      <StatCard label="Total collected today" value={`KES ${money(stats.collected_today)}`} note={<><span className="trend-positive"><ArrowUpRight size={13} /> Live</span> across all payments</>} icon={ArrowDownToLine} tone="green" />
      <StatCard label="Active check-ins" value={money(stats.checkins_today)} note={<><span className="trend-neutral"><Activity size={13} /> Today</span> successful entries</>} icon={BadgeCheck} tone="blue" />
      <StatCard label="Pending STK pushes" value={money(stats.pending_pushes)} note={<><span className="trend-wait"><span className="pending-dot" /> Awaiting PIN</span> on member phones</>} icon={Smartphone} tone="amber" />
      <StatCard label="Registered cards" value={money(stats.registered_cards)} note={<><span className="trend-neutral"><CreditCard size={13} /> Active</span> RFID cards linked</>} icon={CreditCard} tone="purple" />
    </div>
    <section className="content-card activity-card">
      <div className="card-heading"><div><div className="section-title"><h2>Live tap activity</h2><span className="live-pill"><i /> LIVE</span></div><p>Real-time payments and member check-ins</p></div><button className="button button-light" onClick={() => setPage('transactions')}>View all activity <ArrowUpRight size={15} /></button></div>
      <ActivityTable rows={data?.recent || []} loading={loading} compact />
      <div className="table-footer"><span><i className="live-dot" /> Updating in real time</span>{canManage && <button onClick={onSimulate}><Radio size={15} /> Test a card tap</button>}</div>
    </section>
    {canManage && <div className="bottom-grid">
      <section className="content-card quick-card"><div className="small-card-icon"><Radio size={18} /></div><div><h3>Ready for your next tap?</h3><p>Try the complete payment flow without an RFID reader.</p></div><button className="button button-primary" onClick={onSimulate}>Run a test tap <ArrowUpRight size={15} /></button></section>
      <section className="content-card setup-card"><div className="setup-check"><ShieldCheck size={18} /></div><div><h3>Your workspace is ready</h3><p>Members can tap, pay with M-Pesa, and check in.</p></div><span className="setup-progress">3 / 3 <Check size={13} /></span></section>
    </div>}
  </div>;
}

const memberKinds = ['Gym Day-Pass', 'Event Ticket', 'Chama Contribution'];
function MembersPage({ members, refresh, lastCard, notify, readOnly }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('active');
  const [showForm, setShowForm] = useState(false);
  const [editMember, setEditMember] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ full_name: '', phone: '', membership_type: memberKinds[0], fee_amount: '', card_uid: '' });
  const visible = useMemo(() => members.filter((member) => {
    const matchesFilter = filter === 'all' || (filter === 'active' ? member.active : !member.active);
    const text = `${member.full_name} ${member.phone} ${member.card_uid}`.toLowerCase();
    return matchesFilter && text.includes(query.toLowerCase());
  }), [members, filter, query]);
  function openForm(member = null) {
    setEditMember(member);
    setForm(member ? { ...member, fee_amount: String(member.fee_amount) } : {
      full_name: '', phone: '', membership_type: memberKinds[0], fee_amount: '', card_uid: lastCard?.card_uid || '',
    });
    setShowForm(true);
  }
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api(editMember ? `/api/members/${editMember.id}` : '/api/members', {
        method: editMember ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...form, fee_amount: Number(form.fee_amount) }),
      });
      notify(editMember ? 'Member updated successfully.' : 'Member registered successfully.', 'success');
      setShowForm(false);
      await refresh();
    } catch (error) { notify(error.message, 'error'); }
    finally { setBusy(false); }
  }
  async function toggleActive(member) {
    try {
      await api(`/api/members/${member.id}`, { method: 'PATCH', body: JSON.stringify({ active: !member.active }) });
      notify(member.active ? 'Card deactivated.' : 'Card activated.', 'success');
      await refresh();
    } catch (error) { notify(error.message, 'error'); }
  }
  return <div className="page-content">
    <div className="page-heading"><div><div className="eyebrow">YOUR COMMUNITY</div><h1>Members & cards</h1><p>{readOnly ? 'Browse member profiles and linked RFID cards.' : 'Manage your members, memberships and linked RFID cards.'}</p></div>{!readOnly && <button className="button button-primary" onClick={() => openForm()}><Plus size={17} /> Register member</button>}</div>
    {!readOnly && lastCard && <div className="scan-banner"><div className="scan-banner-icon"><Radio size={18} /></div><div><b>Unlinked card detected</b><span>Card <code>{lastCard.card_uid}</code> was just scanned. Add a member to link it.</span></div><button className="button button-outline" onClick={() => openForm()}><Plus size={15} /> Link this card</button></div>}
    <section className="content-card member-list-card">
      <div className="list-toolbar"><div className="toolbar-tabs">{[['active', 'Active'], ['inactive', 'Inactive'], ['all', 'All members']].map(([value, label]) => <button className={filter === value ? 'tab-active' : ''} key={value} onClick={() => setFilter(value)}>{label}<span>{value === 'all' ? members.length : members.filter((member) => value === 'active' ? member.active : !member.active).length}</span></button>)}</div><label className="search-field"><Search size={16} /><input placeholder="Search members..." value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label></div>
      <div className="table-wrap"><table className="data-table members-table"><thead><tr><th>MEMBER</th><th>MEMBERSHIP</th><th>RFID CARD UID</th><th>FEE</th><th>STATUS</th>{!readOnly && <th>ACTIONS</th>}</tr></thead>
        <tbody>{visible.map((member) => <tr key={member.id}><td><div className="member-cell"><div className={`member-avatar avatar-${member.id % 5}`}>{member.full_name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><div className="member-name"><b>{member.full_name}</b><span>{member.phone}</span></div></div></td><td><span className="membership-chip">{member.membership_type}</span></td><td><span className="uid-text">{member.card_uid}</span></td><td><span className="amount-text">KES {money(member.fee_amount)}</span></td><td><span className={`member-state ${member.active ? 'member-state-active' : 'member-state-inactive'}`}><i />{member.active ? 'Active' : 'Inactive'}</span></td>{!readOnly && <td><div className="row-actions"><button onClick={() => openForm(member)}>Edit</button><button onClick={() => toggleActive(member)}>{member.active ? 'Deactivate' : 'Activate'}</button></div></td>}</tr>)}</tbody>
      </table>{!visible.length && <TableEmpty title="No members found" message={query ? 'Try another search term.' : 'Register a member to get started.'} />}</div>
      <div className="table-footer"><span>Showing <b>{visible.length}</b> of <b>{members.length}</b> members</span></div>
    </section>
    {showForm && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setShowForm(false)}><div className="modal member-modal">
      <div className="modal-heading"><div><div className="eyebrow">{editMember ? 'MEMBER DETAILS' : 'NEW MEMBER'}</div><h2>{editMember ? 'Edit member' : 'Register a member'}</h2><p>Set up a profile and link an RFID card.</p></div><button className="icon-button" onClick={() => setShowForm(false)} aria-label="Close"><X size={19} /></button></div>
      <form className="member-form" onSubmit={submit}>
        <label>Full name<input required autoFocus placeholder="e.g. Wanjiku Kamau" value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} /></label>
        <label>M-Pesa phone number<div className="phone-input"><input required inputMode="numeric" pattern="254[71][0-9]{8}" placeholder="254712345678" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value.replace(/\s/g, '') })} /></div><small>Use format 2547XXXXXXXX or 2541XXXXXXXX</small></label>
        <div className="form-two-col"><label>Membership type<select value={form.membership_type} onChange={(event) => setForm({ ...form, membership_type: event.target.value })}>{memberKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label><label>Fee amount (KES)<input required type="number" min="1" step="1" placeholder="500" value={form.fee_amount} onChange={(event) => setForm({ ...form, fee_amount: event.target.value })} /></label></div>
        <label>RFID card UID<div className="uid-input"><Radio size={16} /><input required placeholder="e.g. 04:A3:8F:2B" value={form.card_uid} onChange={(event) => setForm({ ...form, card_uid: event.target.value })} /></div>{lastCard && !editMember && <button type="button" className="link-card-button" onClick={() => setForm({ ...form, card_uid: lastCard.card_uid })}><Radio size={13} /> Link last scanned card <b>{lastCard.card_uid}</b></button>}</label>
        <div className="modal-footer"><button type="button" className="button button-outline" onClick={() => setShowForm(false)}>Cancel</button><button disabled={busy} className="button button-primary">{busy && <LoaderCircle className="spin" size={16} />}{editMember ? 'Save changes' : 'Register member'}</button></div>
      </form>
    </div></div>}
  </div>;
}

function TransactionsPage({ notify }) {
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState({ status: '', from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
      setRows(await api(`/api/transactions?${params}`));
    } catch (error) { notify(error.message, 'error'); }
    finally { setLoading(false); }
  }, [filters, notify]);
  useEffect(() => { refresh(); }, [refresh]);
  function exportCsv() {
    const headers = ['Member', 'Card UID', 'Phone', 'Amount (KES)', 'Status', 'M-Pesa Receipt', 'Timestamp'];
    const csvRows = [headers, ...rows.map((row) => [row.member_name || 'Unregistered', row.card_uid, row.phone || '', row.amount, row.status, row.mpesa_receipt || '', row.created_at])];
    const csv = csvRows.map((row) => row.map((field) => `"${String(field ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'tapflow-transactions.csv';
    anchor.click();
    URL.revokeObjectURL(url);
    notify('Transaction CSV exported.', 'success');
  }
  return <div className="page-content">
    <div className="page-heading"><div><div className="eyebrow">PAYMENT OPERATIONS</div><h1>Transactions</h1><p>Review M-Pesa payments and reconcile receipts.</p></div><button className="button button-primary" onClick={exportCsv}><ArrowDownToLine size={16} /> Export to CSV</button></div>
    <div className="recon-summary"><div className="recon-icon"><ArrowDownUp size={18} /></div><div><b>Transaction reconciliation</b><span>Showing up to 500 most recent records. Use filters to narrow your view.</span></div><div className="recon-count"><b>{rows.length}</b><span>records</span></div></div>
    <section className="content-card transaction-card"><div className="filter-toolbar">
      <div className="filter-label"><Filter size={16} /> Filters</div>
      <label className="filter-control"><span>Status</span><select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">All statuses</option><option>Paid</option><option>Pending</option><option>Failed</option><option>Unregistered</option></select></label>
      <label className="filter-control"><span>From</span><input type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label>
      <label className="filter-control"><span>To</span><input type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label>
      <button className="button button-light refresh-button" onClick={refresh}>Refresh <Activity size={14} /></button>
    </div><ActivityTable rows={rows} loading={loading} /><div className="table-footer"><span>Showing <b>{rows.length}</b> transactions</span><span>Currency: KES · Timezone: EAT</span></div></section>
  </div>;
}

function SimulateModal({ members, close, onTap, notify }) {
  const [uid, setUid] = useState(members.find((item) => item.active)?.card_uid || '');
  const [busy, setBusy] = useState(false);
  const selected = members.find((member) => member.card_uid.toLowerCase() === uid.toLowerCase());
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api('/api/rfid/tap', { method: 'POST', body: JSON.stringify({ card_uid: uid, device_id: 'dashboard-simulator' }) });
      if (result.status === 'unregistered') notify(`Unregistered card ${result.card_uid} scanned.`, 'error');
      else if (result.demo) {
        notify('Demo STK Push sent. Complete the test payment from the prompt.', 'success');
        onTap(result.checkout_request_id, true);
      } else {
        notify('STK Push sent. Check the member phone to enter the M-Pesa PIN.', 'success');
        onTap(result.checkout_request_id, false);
      }
      close();
    } catch (error) { notify(error.message, 'error'); }
    finally { setBusy(false); }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}><div className="modal simulate-modal">
    <div className="modal-heading"><div><div className="eyebrow">HARDWARE-FREE TEST</div><h2>Simulate a card tap</h2><p>Send an STK Push to a registered member.</p></div><button className="icon-button" onClick={close} aria-label="Close"><X size={19} /></button></div>
    <div className="sim-info"><Smartphone size={17} /><span>We'll prompt the selected member to pay with M-Pesa.</span></div>
    <form className="member-form" onSubmit={submit}><label>Select RFID card<select value={uid} onChange={(event) => setUid(event.target.value)}><option value="" disabled>Choose a registered card</option>{members.filter((member) => member.active).map((member) => <option key={member.id} value={member.card_uid}>{member.full_name} · {member.card_uid}</option>)}</select></label>
      {selected && <div className="tap-preview"><div className="member-avatar avatar-2">{selected.full_name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><div><b>{selected.full_name}</b><span>{selected.phone}</span></div><strong>KES {money(selected.fee_amount)}</strong></div>}
      {!members.some((member) => member.active) && <p className="empty-inline">Register an active member before simulating a tap.</p>}
      <div className="modal-footer"><button type="button" className="button button-outline" onClick={close}>Cancel</button><button disabled={busy || !selected} className="button button-primary">{busy ? <LoaderCircle className="spin" size={16} /> : <Radio size={16} />} Simulate tap & send STK</button></div>
    </form>
  </div></div>;
}

function Toast({ toast, dismiss }) {
  if (!toast) return null;
  return <div className={`toast toast-${toast.type}`}><span>{toast.type === 'success' ? <Check size={17} /> : <X size={17} />}</span>{toast.message}<button onClick={dismiss} aria-label="Dismiss"><X size={15} /></button></div>;
}

function LoginPage({ onLogin, darkMode, onToggleTheme }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      onLogin(result.user);
    } catch (loginError) { setError(loginError.message); }
    finally { setBusy(false); }
  }
  return <main className="login-screen">
    <button className="login-theme-toggle" onClick={onToggleTheme} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}>{darkMode ? <Sun size={18} /> : <Moon size={18} />}</button>
    <div className="login-layout">
      <section className="login-brand-panel">
        <div className="login-brand"><span className="brand-mark"><Radio size={20} strokeWidth={2.5} /></span><b>tapflow</b></div>
        <div className="login-promo">
          <div className="login-eyebrow"><span className="live-dot" /> PAYMENTS, MADE SIMPLE</div>
          <h1>Every tap.<br />A better way in.</h1>
          <p>One seamless tap for payments, check-ins, and the moments that bring your community together.</p>
          <div className="login-feature"><span><CreditCard size={16} /></span><div><b>Tap in. Pay up.</b><small>Fast, secure M-Pesa payments with RFID</small></div></div>
          <div className="login-feature"><span><ShieldCheck size={16} /></span><div><b>Built for your community</b><small>Made for gyms, events and Chamas</small></div></div>
        </div>
        <div className="login-brand-footer"><span><i className="footer-dot" /> Secure workspace</span><span>Made for Kenya <b>♥</b></span></div>
      </section>
      <section className="login-form-panel">
        <div className="login-form-wrap">
          <div className="login-mobile-brand"><span className="brand-mark"><Radio size={20} strokeWidth={2.5} /></span><b>tapflow</b></div>
          <div className="login-overline">WELCOME BACK</div>
          <h2>Sign in to TapFlow</h2>
          <p className="login-subtitle">Enter your account details to continue to your workspace.</p>
          <form onSubmit={submit} className="login-form">
            <label>Username<input autoFocus autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Your username" /></label>
            <label>Password<input autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /></label>
            {error && <div className="login-error" role="alert"><X size={15} />{error}</div>}
            <button className="button button-primary login-submit" disabled={busy}>{busy && <LoaderCircle className="spin" size={16} />}Sign in <ArrowUpRight size={16} /></button>
          </form>
          <div className="login-role-note"><ShieldCheck size={15} /><span>Accounts are managed by your workspace administrator.</span></div>
        </div>
        <div className="login-copyright">© {new Date().getFullYear()} TapFlow Technologies <span>·</span> Nairobi, Kenya</div>
      </section>
    </div>
  </main>;
}

function AccountsPage({ notify }) {
  const [accounts, setAccounts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ display_name: '', username: '', password: '' });
  const refresh = useCallback(async () => setAccounts(await api('/api/accounts')), []);
  useEffect(() => {
    refresh().catch((error) => notify(error.message, 'error'));
  }, [refresh, notify]);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/api/accounts', { method: 'POST', body: JSON.stringify(form) });
      setForm({ display_name: '', username: '', password: '' });
      await refresh();
      notify('Read-only account created.', 'success');
    } catch (error) { notify(error.message, 'error'); }
    finally { setBusy(false); }
  }
  return <div className="page-content">
    <div className="page-heading"><div><div className="eyebrow">WORKSPACE ACCESS</div><h1>User accounts</h1><p>Create staff accounts with view-only access to member and payment records.</p></div></div>
    <div className="accounts-layout">
      <section className="content-card account-form-card">
        <div className="account-card-heading"><div className="account-icon"><UserPlus size={18} /></div><div><h2>Create a viewer account</h2><p>Viewer accounts cannot add, edit or deactivate records.</p></div></div>
        <form className="account-form" onSubmit={submit}>
          <label>Full name<input required maxLength={80} value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} placeholder="e.g. Alex Kamau" /></label>
          <label>Username<input required minLength={3} maxLength={30} pattern="[A-Za-z0-9._-]{3,30}" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder="e.g. alex.kamau" /><small>3–30 letters, numbers, dots, underscores or hyphens.</small></label>
          <label>Temporary password<input required minLength={10} maxLength={128} type="password" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="At least 10 characters" /><small>Share this securely with the new account holder.</small></label>
          <button className="button button-primary" disabled={busy}>{busy && <LoaderCircle className="spin" size={15} />}Create viewer account</button>
        </form>
      </section>
      <section className="content-card accounts-list-card">
        <div className="accounts-list-heading"><div><h2>Workspace accounts</h2><p>{accounts.length} account{accounts.length === 1 ? '' : 's'} with access to TapFlow</p></div><Users size={18} /></div>
        <div className="accounts-list">{accounts.map((account) => <div className="account-row" key={account.id}>
          <div className="member-avatar avatar-2">{account.display_name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div>
          <div className="account-row-name"><b>{account.display_name}</b><span>@{account.username}</span></div>
          <span className={`role-chip ${account.role === 'admin' ? 'role-chip-admin' : ''}`}>{account.role === 'admin' ? 'Administrator' : 'Viewer'}</span>
        </div>)}</div>
        <div className="account-security-note"><ShieldCheck size={15} /><span>Passwords are securely hashed. Viewer access is enforced by the API.</span></div>
      </section>
    </div>
  </div>;
}

export default function App() {
  const [page, setPage] = useState('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dashboard, setDashboard] = useState(null);
  const [members, setMembers] = useState([]);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showSimulator, setShowSimulator] = useState(false);
  const [toast, setToast] = useState(null);
  const [pendingDemo, setPendingDemo] = useState(null);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('tapflow-theme') === 'dark');
  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type });
    window.clearTimeout(window.toastTimeout);
    window.toastTimeout = window.setTimeout(() => setToast(null), 4200);
  }, []);
  useEffect(() => {
    document.body.dataset.theme = darkMode ? 'dark' : 'light';
    localStorage.setItem('tapflow-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);
  useEffect(() => {
    let active = true;
    api('/api/auth/session')
      .then((result) => { if (active) setUser(result.user); })
      .catch((error) => { if (active) notify(error.message, 'error'); })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, [notify]);
  const refresh = useCallback(async () => {
    try {
      const [data, memberRows, status] = await Promise.all([
        api('/api/dashboard'), api('/api/members'), api('/api/health'),
      ]);
      setDashboard(data);
      setMembers(memberRows);
      setHealth(status);
    } catch (error) {
      if (error.message === 'Sign in to continue.' || error.message.includes('session has expired')) {
        setUser(null);
      } else notify(error.message, 'error');
    }
    finally { setLoading(false); }
  }, [notify]);
  useEffect(() => {
    if (!user || authLoading) return undefined;
    refresh();
    const interval = window.setInterval(refresh, 5000);
    return () => window.clearInterval(interval);
  }, [user, authLoading, refresh]);
  useEffect(() => {
    if (!pendingDemo || user?.role !== 'admin') return undefined;
    const interval = window.setInterval(async () => {
      try {
        await api(`/api/demo/complete/${encodeURIComponent(pendingDemo)}`, { method: 'POST' });
        setPendingDemo(null);
        notify('Demo payment completed — check-in recorded.', 'success');
        refresh();
      } catch (error) { setPendingDemo(null); notify(error.message, 'error'); }
    }, 8500);
    return () => window.clearInterval(interval);
  }, [pendingDemo, user, notify, refresh]);
  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST' }); }
    catch (error) { notify(error.message, 'error'); }
    setUser(null);
    setDashboard(null);
    setMembers([]);
    setPage('overview');
    setShowSimulator(false);
  }
  if (authLoading) return <div className="app-loading"><div className="brand-mark"><Radio size={20} /></div><span>Loading your workspace…</span></div>;
  if (!user) return <><LoginPage onLogin={(account) => { setUser(account); setPage('overview'); }} darkMode={darkMode} onToggleTheme={() => setDarkMode((value) => !value)} /><Toast toast={toast} dismiss={() => setToast(null)} /></>;
  const canManage = user.role === 'admin';
  return <div className="app-shell">
    <Sidebar page={page} setPage={setPage} mobileOpen={mobileOpen} closeMobile={() => setMobileOpen(false)} user={user} />
    <main className="main-panel"><Header page={page} setMobileOpen={setMobileOpen} health={health} user={user} darkMode={darkMode} onToggleTheme={() => setDarkMode((value) => !value)} onLogout={logout} />
      {page === 'overview' && <Dashboard data={dashboard} loading={loading} onSimulate={() => setShowSimulator(true)} setPage={setPage} canManage={canManage} displayName={user.display_name.split(' ')[0]} />}
      {page === 'members' && <MembersPage members={members} refresh={refresh} lastCard={dashboard?.last_unregistered} notify={notify} readOnly={!canManage} />}
      {page === 'transactions' && <TransactionsPage notify={notify} />}
      {page === 'accounts' && canManage && <AccountsPage notify={notify} />}
      <footer className="page-footer"><span>© {new Date().getFullYear()} TapFlow Technologies</span><div><span><i className="footer-dot" /> All systems operational</span><span>Built for Kenya <b>♥</b></span></div></footer>
    </main>
    {showSimulator && canManage && <SimulateModal members={members} close={() => setShowSimulator(false)} onTap={(id, demo) => { if (demo) setPendingDemo(id); refresh(); }} notify={notify} />}
    <Toast toast={toast} dismiss={() => setToast(null)} />
  </div>;
}
