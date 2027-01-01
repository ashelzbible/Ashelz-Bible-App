import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import type { Conv, Msg } from '../lib/types.ts';
import { convTitle, listTime, preview } from '../lib/format.ts';
import { go, useLayout, useRoute } from '../lib/route.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Empty, ListSkeleton } from '../ui/Misc.tsx';
import { Confirm, useMenu, type MenuItem } from '../ui/Overlay.tsx';
import { PaneFrame } from './Frame.tsx';
import { useBackClose } from '../lib/backclose.ts';
import { deleteChat, patchState, guard, markAllRead } from '../lib/actions.ts';
import { Ticks } from './Bubble.tsx';
import { MuteDialog, NewChatDialog, NewGroupDialog, NewCommunityDialog, BroadcastDialog } from './Dialogs.tsx';

function lastPreview(c: Conv, meId: string, nameOf: (id: string) => string) {
  const m = c.lastMessage;
  if (c.draft) return { draft: true, text: c.draft, icon: undefined as string | undefined };
  if (!m) return { text: c.kind === 'direct' ? 'Say hello 👋' : 'No messages yet', icon: undefined as string | undefined };
  const p = preview(m);
  const prefix = c.kind !== 'direct' && m.kind !== 'system' && m.senderId ? (m.senderId === meId ? 'You: ' : `${nameOf(m.senderId)}: `) : '';
  return { text: `${prefix}${p.text}`, icon: p.icon, draft: false };
}

export function ConvRow({ c, selected, onOpen, onMenu, query, selecting, picked, onPick }: { selecting?: boolean; picked?: boolean; onPick?: () => void; c: Conv; selected: boolean; onOpen: () => void; onMenu: (e: React.MouseEvent | { clientX: number; clientY: number }, c: Conv) => void; query?: string }) {
  const meId = useStore((s) => s.me!.id);
  const members = useStore((s) => s.members[c.id]);
  const online = useStore((s) => (c.other ? !!s.online[c.other.id] : false));
  const typing = useStore((s) => Object.entries(s.typing[c.id] ?? {}).some(([u, exp]) => u !== meId && exp > Date.now()));
  const status = useStore((s) => s.wm[c.id]);
  const nameOf = (id: string) => members?.find((m) => m.id === id)?.displayName.split(' ')[0] ?? c.lastMessage?.senderName?.split(' ')[0] ?? 'Someone';
  const p = lastPreview(c, meId, nameOf);
  const title = convTitle(c);
  const lm = c.lastMessage;
  const mine = lm && lm.senderId === meId && lm.kind !== 'system';
  const st = mine ? (lm!.status === 'sending' || lm!.status === 'queued' || lm!.status === 'failed' ? lm!.status : status && lm!.seq <= status.read ? 'read' : status && lm!.seq <= status.delivered ? 'delivered' : 'sent') : null;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined); const held = useRef(0);
  const hasUnread = c.unread > 0 || c.markedUnread;
  const hl = (t: string) => {
    if (!query) return t; const i = t.toLowerCase().indexOf(query.toLowerCase()); if (i < 0) return t;
    return <>{t.slice(0, i)}<mark>{t.slice(i, i + query.length)}</mark>{t.slice(i + query.length)}</>;
  };
  return (
    <li>
      <button className={`conv-row ${selected && !selecting ? 'sel' : ''} ${picked ? 'picked' : ''}`} aria-pressed={selecting ? !!picked : undefined} onClick={() => { if (Date.now() - held.current < 700) return; if (selecting) onPick?.(); else onOpen(); }} onContextMenu={(e) => { e.preventDefault(); onMenu(e, c); }}
        onTouchStart={(e) => { const t = e.touches[0]; held.current = 0; if (selecting) return; timer.current = setTimeout(() => { held.current = Date.now(); navigator.vibrate?.(12); onMenu({ clientX: t.clientX, clientY: t.clientY }, c); }, 480); }} onTouchEnd={() => clearTimeout(timer.current)} onTouchMove={() => clearTimeout(timer.current)}>
        <Avatar id={c.other?.id ?? c.id} name={title} mediaId={c.kind === 'direct' ? c.other?.avatarMediaId : c.avatarMediaId} size={52} group={c.kind !== 'direct'} online={online} />
        {picked ? <span className="pick-tick"><Icon name="check" size={14} stroke={3.2} /></span> : null}
        <span className="conv-main">
          <span className="conv-line">
            <span className={`conv-name truncate ${hasUnread ? 'strong' : ''}`}>{hl(title)}{c.kind === 'channel' ? <Icon name="megaphone" size={14} className="inl" /> : null}</span>
            <span className={`conv-time ${hasUnread ? 'unread' : ''}`}>{listTime(c.lastMessageAt)}</span>
          </span>
          <span className="conv-line">
            <span className="conv-prev truncate">
              {typing ? <span className="typing-txt">typing…</span> : <>
                {p.draft ? <span className="draft">Draft: </span> : st ? <Ticks status={st as any} size={16} /> : null}
                {!p.draft && p.icon ? <Icon name={p.icon as any} size={15} className="inl" /> : null}
                <span>{p.text}</span></>}
            </span>
            <span className="conv-badges">
              {c.muted ? <Icon name="bell-off" size={15} className="muted" /> : null}
              {c.pinned ? <Icon name="pin" size={15} className="muted" /> : null}
              {c.unreadMentions > 0 ? <span className="badge" aria-label="mention">@</span> : null}
              {c.unread > 0 ? <span className={`badge ${c.muted ? 'muted' : ''}`} aria-label={`${c.unread} unread`}>{c.unread > 99 ? '99+' : c.unread}</span> : c.markedUnread ? <span className="dot" aria-label="marked unread" /> : null}
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

export function ConvContextMenu() {
  const m = useMenu();
  const folders = useStore((s) => s.folders); const [mute, setMute] = useState<string[] | null>(null); const [del, setDel] = useState<Conv | null>(null);
  const open = (e: any, c: Conv) => {
    const items: MenuItem[] = [
      { label: c.pinned ? 'Unpin chat' : 'Pin chat', icon: c.pinned ? 'unpin' : 'pin', onClick: () => guard(patchState(c.id, { pinned: !c.pinned })) },
      { label: c.muted ? 'Unmute notifications' : 'Mute notifications', icon: c.muted ? 'bell' : 'bell-off', onClick: () => (c.muted ? void guard(patchState(c.id, { mutedUntil: null })) : setMute([c.id])) },
      { label: c.archived ? 'Unarchive' : 'Archive', icon: 'archive', onClick: () => guard(patchState(c.id, { archived: !c.archived })) },
      { label: c.markedUnread || c.unread ? 'Mark as read' : 'Mark as unread', icon: 'eye', onClick: () => guard(patchState(c.id, { markedUnread: !(c.markedUnread || c.unread > 0) })) },
      { label: c.favorite ? 'Remove from favorites' : 'Add to favorites', icon: 'star', onClick: () => guard(patchState(c.id, { favorite: !c.favorite })) },
      ...folders.map((f): MenuItem => ({ label: c.folder === f.name ? `Remove from ${f.name}` : `Move to ${f.name}`, icon: 'folder', onClick: () => guard(patchState(c.id, { folder: c.folder === f.name ? null : f.name })) })),
      { label: 'Delete chat', icon: 'trash', danger: true, hidden: c.kind !== 'direct', onClick: () => setDel(c) },
    ];
    m.open(items, e);
  };
  return { open, node: <>{m.node}{mute ? <MuteDialog ids={mute} onClose={() => setMute(null)} /> : null}{del ? <DeleteChats list={[del]} onClose={() => setDel(null)} /> : null}</> };
}

function DeleteChats({ list, onClose, onDone }: { list: Conv[]; onClose: () => void; onDone?: () => void }) {
  return <Confirm title={list.length > 1 ? `Delete ${list.length} chats?` : `Delete chat with ${convTitle(list[0])}?`} text="The chat is removed from your list. It comes back if they message you again." confirm="Delete" danger onClose={onClose}
    onConfirm={async () => { await guard(Promise.all(list.map((c) => deleteChat(c.id)))); onDone?.(); onClose(); }} />;
}

/** The bar that replaces the header while chats are selected on a phone. */
function SelectionBar({ list, onEnd, onAll }: { list: Conv[]; onEnd: () => void; onAll: () => void }) {
  const menu = useMenu(); const [mute, setMute] = useState(false); const [del, setDel] = useState(false);
  const each = (body: Record<string, unknown>) => { void guard(Promise.all(list.map((c) => patchState(c.id, body)))); onEnd(); };
  const all = (k: 'pinned' | 'archived' | 'muted' | 'favorite') => list.every((c) => c[k]);
  const unread = list.some((c) => c.unread > 0 || c.markedUnread);
  return (
    <div className="sel-bar" role="toolbar" aria-label="Selected chats">
      <button className="icon-btn" onClick={onEnd} aria-label="Cancel selection"><Icon name="back" /></button><b className="grow sel-n">{list.length}</b>
      <button className="icon-btn" onClick={() => each({ pinned: !all('pinned') })} aria-label={all('pinned') ? 'Unpin' : 'Pin'}><Icon name={all('pinned') ? 'unpin' : 'pin'} /></button>
      {list.every((c) => c.kind === 'direct') ? <button className="icon-btn" onClick={() => setDel(true)} aria-label="Delete"><Icon name="trash" /></button> : null}
      <button className="icon-btn" onClick={() => (all('muted') ? each({ mutedUntil: null }) : setMute(true))} aria-label={all('muted') ? 'Unmute' : 'Mute'}><Icon name={all('muted') ? 'bell' : 'bell-off'} /></button>
      <button className="icon-btn" onClick={() => each({ archived: !all('archived') })} aria-label={all('archived') ? 'Unarchive' : 'Archive'}><Icon name="archive" /></button>
      <button className="icon-btn" aria-label="More actions" onClick={(e) => menu.open([
        { label: unread ? 'Mark as read' : 'Mark as unread', icon: 'eye', onClick: () => each({ markedUnread: !unread }) },
        { label: 'Select all', icon: 'check', onClick: onAll },
        { label: all('favorite') ? 'Remove from Favourites' : 'Add to Favourites', icon: 'heart', onClick: () => each({ favorite: !all('favorite') }) },
        { label: list[0]?.kind === 'direct' ? 'View contact' : 'Group info', icon: 'info', hidden: list.length !== 1, onClick: () => { go(`chats/${list[0].id}/info`); onEnd(); } },
      ], e)}><Icon name="more" /></button>
      {menu.node}{mute ? <MuteDialog ids={list.map((c) => c.id)} onClose={() => { setMute(false); onEnd(); }} /> : null}{del ? <DeleteChats list={list} onClose={() => setDel(false)} onDone={onEnd} /> : null}
    </div>
  );
}

type Filter = 'all' | 'unread' | 'favorites' | 'groups' | `f:${string}`;

export function ChatList() {
  const route = useRoute(); const layout = useLayout();
  const order = useStore((s) => s.convOrder);
  const convs = useStore((s) => s.convs);
  const loaded = useStore((s) => s.booted && (order.length > 0 || Object.keys(s.convs).length > 0 || s.conn === 'online'));
  const folders = useStore((s) => s.folders);
  const me = useStore((s) => s.me!);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [dlg, setDlg] = useState<null | 'chat' | 'group' | 'community' | 'broadcast'>(null);
  const [hits, setHits] = useState<Msg[] | null>(null);
  const [sel, setSel] = useState<Set<string> | null>(null);
  useBackClose(() => setSel(null), !!sel);
  const pick = (id: string) => setSel((s) => { const n = new Set(s ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n.size ? n : null; });
  const ctx = ConvContextMenu();
  const menu = useMenu();
  useEffect(() => { const h = () => setShowArchived((v) => !v); window.addEventListener('wz-archived', h); return () => window.removeEventListener('wz-archived', h); }, []);
  const archivedCount = order.filter((id) => convs[id]?.archived).length;

  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    const t = setTimeout(() => api.get(`/api/search?q=${encodeURIComponent(q.trim())}&type=messages&limit=20`).then((r) => setHits(r.messages)).catch(() => setHits([])), 300);
    return () => clearTimeout(t);
  }, [q]);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return order.map((id) => convs[id]).filter(Boolean).filter((c) => {
      if (term) return convTitle(c).toLowerCase().includes(term);
      if (showArchived) return c.archived;
      if (c.archived) return false;
      if (filter === 'unread') return c.unread > 0 || c.markedUnread;
      if (filter === 'favorites') return c.favorite;
      if (filter === 'groups') return c.kind !== 'direct';
      if (filter.startsWith('f:')) return c.folder === filter.slice(2);
      return true;
    });
  }, [order, convs, q, filter, showArchived]);

  const open = (id: string) => go(`chats/${id}`);
  const search = (
    <div className={layout === 'desktop' ? 'rail-search' : 'm-search'}>
      <Icon name="search" size={18} /><input aria-label="Search chats" placeholder={layout === 'desktop' ? 'Search or start new chat' : 'Search'} value={q} onChange={(e) => setQ(e.target.value)} />
      {q ? <button className="icon-btn" onClick={() => setQ('')} aria-label="Clear search"><Icon name="x" size={16} /></button> : null}
    </div>
  );
  const actions = (<>
    {layout === 'desktop' ? <button className="icon-btn on-dark" onClick={() => setDlg('chat')} aria-label="New chat" title="New chat"><Icon name="chat-plus" /></button> : null}
    {layout !== 'desktop' ? <button className="icon-btn on-dark" onClick={() => go('status/new/camera')} aria-label="Camera" title="Camera: post a photo or video status"><Icon name="camera" /></button> : null}
    <button className="icon-btn on-dark" aria-label="More options" onClick={(e) => menu.open([
      { label: 'New group', icon: 'users', onClick: () => setDlg('group') },
      { label: 'Broadcast lists', icon: 'megaphone', onClick: () => setDlg('broadcast') },
      { label: 'Linked devices', icon: 'laptop', onClick: () => go('settings/devices') },
      { label: 'Starred', icon: 'star', onClick: () => go('settings/starred') },
      { label: 'Read all', icon: 'check-check', onClick: () => void markAllRead() },
      { label: 'Settings', icon: 'settings', onClick: () => go('settings') },
    ], e)}><Icon name="more" /></button>
  </>);
  const filters = (<>
    {(['all', 'unread', 'favorites', 'groups'] as const).map((f) => <button key={f} className="chip" aria-pressed={filter === f && !showArchived} onClick={() => { setFilter(f); setShowArchived(false); }}>{f[0].toUpperCase() + f.slice(1)}</button>)}
    {folders.map((f) => <button key={f.id} className="chip" aria-pressed={filter === `f:${f.name}`} onClick={() => { setFilter(`f:${f.name}`); setShowArchived(false); }}><Icon name="folder" size={14} />{f.name}</button>)}
  </>);

  const body = !loaded ? <ListSkeleton /> : (
    <>
      {archivedCount > 0 && !showArchived && !q && filter === 'all' ? <button className="archived-row" onClick={() => setShowArchived(true)}><Icon name="archive" size={20} /><span>Archived</span><span className="muted">{archivedCount}</span></button> : null}
      {showArchived ? <button className="archived-row" onClick={() => setShowArchived(false)}><Icon name="back" size={20} /><span>Archived chats</span></button> : null}
      {list.length ? <ul className="conv-list">{list.map((c) => <ConvRow key={c.id} c={c} selected={route.tab === 'chats' && route.id === c.id} onOpen={() => open(c.id)} onMenu={layout === 'mobile' ? () => setSel((s) => new Set([...(s ?? []), c.id])) : ctx.open} selecting={!!sel} picked={!!sel?.has(c.id)} onPick={() => pick(c.id)} query={q.trim()} />)}</ul>
        : <Empty icon="chat" title={q ? 'No chats found' : filter !== 'all' ? 'Nothing here yet' : 'No conversations yet'} text={q ? 'Try another name.' : filter !== 'all' ? 'Chats matching this filter will appear here.' : 'Start a chat with a friend, or create a group.'} action={!q && filter === 'all' ? <button className="btn btn-primary" onClick={() => setDlg('chat')}><Icon name="chat-plus" size={18} />New chat</button> : undefined} />}
      {hits && hits.length ? <><h4 className="list-sub">Messages</h4><ul className="conv-list">{hits.map((m) => {
        const c = convs[m.conversationId]; if (!c) return null;
        return <li key={m.id}><button className="conv-row" onClick={() => go(`chats/${c.id}/m/${m.seq}`)}><Avatar id={c.other?.id ?? c.id} name={convTitle(c)} mediaId={c.kind === 'direct' ? c.other?.avatarMediaId : c.avatarMediaId} size={44} group={c.kind !== 'direct'} /><span className="conv-main"><span className="conv-line"><span className="conv-name truncate">{convTitle(c)}</span><span className="conv-time">{listTime(m.createdAt)}</span></span><span className="conv-prev truncate">{m.senderId === me.id ? 'You: ' : ''}{m.body}</span></span></button></li>;
      })}</ul></> : null}
    </>
  );
  return (
    <>
      {sel ? <SelectionBar list={[...sel].map((id) => convs[id]).filter(Boolean)} onEnd={() => setSel(null)} onAll={() => setSel(new Set(list.map((c) => c.id)))} /> : null}
      <PaneFrame title={layout === 'mobile' ? 'HuZiT' : 'Chats'} plain brand search={search} actions={actions} filters={filters}>{body}</PaneFrame>
      {layout !== 'desktop' ? <button className="fab" onClick={() => setDlg('chat')} aria-label="New chat"><Icon name="chat-plus" size={24} /></button> : null}
      {ctx.node}{menu.node}
      {dlg === 'chat' ? <NewChatDialog onClose={() => setDlg(null)} onGroup={() => setDlg('group')} onCommunity={() => setDlg('community')} /> : null}
      {dlg === 'group' ? <NewGroupDialog onClose={() => setDlg(null)} /> : null}
      {dlg === 'community' ? <NewCommunityDialog onClose={() => setDlg(null)} /> : null}
      {dlg === 'broadcast' ? <BroadcastDialog onClose={() => setDlg(null)} /> : null}
    </>
  );
}
