-- "Delete chat" hides a chat from one person's list until a newer message arrives.
alter table conversation_members add column deleted_at_seq bigint;
