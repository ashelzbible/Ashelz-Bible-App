-- The app is now called HuZiT: new default greeting, and existing accounts still on the old default follow it.
alter table user_profiles alter column status_text set default 'Hey there! I am using HuZiT.';
update user_profiles set status_text = 'Hey there! I am using HuZiT.' where status_text = 'Hey there! I am using Wazzupp.';
