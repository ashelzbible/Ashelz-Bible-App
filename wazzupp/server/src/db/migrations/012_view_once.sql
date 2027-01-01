-- View once: the photo or video can be opened one time by each recipient, and the file is deleted once everyone has.
alter table messages add column view_once boolean not null default false;
create table view_once_opens (
  message_id uuid not null references messages(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  opened_at timestamptz not null default now(),
  delivered boolean not null default false, -- false while the download is still running
  primary key (message_id, user_id)
);
create index messages_view_once_waiting on messages(created_at) where view_once and media_id is not null;

-- Statuses go to your contacts, but chatting with someone never saved them as one. Save the people you started a chat with and wrote to.
insert into contacts(owner_id, contact_id)
select c.created_by, o.user_id from conversations c
  join conversation_members o on o.conversation_id = c.id and o.user_id <> c.created_by
  join users u on u.id = o.user_id and u.status = 'active'
 where c.kind = 'direct' and c.created_by is not null
   and exists (select 1 from messages m where m.conversation_id = c.id and m.sender_id = c.created_by)
   and not exists (select 1 from blocks b where (b.blocker_id = c.created_by and b.blocked_id = o.user_id) or (b.blocker_id = o.user_id and b.blocked_id = c.created_by))
on conflict do nothing;
