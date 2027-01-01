-- Server-generated secrets that must survive restarts (web push keys). Values are encrypted by the app.
create table app_secrets (name text primary key, value text not null);
