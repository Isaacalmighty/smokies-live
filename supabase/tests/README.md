# SQL tests
Run against a throwaway local Postgres 16 (not your Supabase project):

    createdb t && psql -d t -f supabase_stub.sql && psql -d t -f ../setup.sql && psql -d t -f groups_privacy_test.sql

The stub stands in for Supabase auth, storage and roles. The test checks that people outside a group cannot read, comment on, like or join it without the code.

Messages, notifications and videos (update 5), with stand-ins for pg_cron and pg_net:

    psql -d t -f supabase_stub.sql -f cron_net_stub.sql -f ../setup.sql -f ../ALL_UPDATES.sql -f messages_test.sql

(delete the `create extension` lines from ALL_UPDATES.sql first; local Postgres doesn't have them). Expected: only the two people in a conversation see it, notifications can only be marked read, a block stops new conversations, and video links must be https or a private group path.

Tags (update 6), after the same setup:

    psql -d t -f tags_test.sql

Expected: only fellow group members stay tagged (no strangers, no yourself, no public-post tags), a tagged person gets one "tag" notification instead of "posted in", and tags added later notify only the newly tagged.

Family locations (update 7), after the same setup:

    psql -d t -f locations_test.sql

Expected: only members of the same group see a shared spot (not other groups, strangers or anon), nobody can write or delete someone else's spot, shares over 7 days are refused, expired shares vanish, and leaving the group or tapping stop deletes the spot.

Website notifications (update 8): the encryption and signing in send-push are checked against http_ece and jose:

    npm i http_ece@1.2.0 jose@5.9.6 typescript@5.6.3   # in any folder
    NODE_PATH=<that folder>/node_modules node webpush_test.mjs

Expected: 7 checks passed. The SQL (08_web_push.sql) runs after the same setup as update 5 plus 03_push.sql.

Events "I'm going" (update 17), after the same setup:

    psql -d t -f ../16_events.sql -f events_test.sql

Expected: people can only add or remove their own "I'm going"; everyone (even signed out) gets the count; names come back only for people in a shared family group (and friends, once update 10 is run); blocked people never show; the helper that decides who knows whom can't be called directly.
Friends (update 10), after the same setup:

    psql -d t -f ../10_friends.sql -f friends_test.sql

Expected: a request becomes a friendship only when the other person says yes, nobody can write friendships directly, friends-only posts reach only the author and their friends (not strangers or anon), strangers can't see anyone's friend list (only the count), unfriending hides friends-only posts again, and a block ends the friendship and stops new requests.

Check-ins (update 13), after supabase_stub.sql and setup.sql:

    psql -d t -f ../13_checkins.sql -f checkins_test.sql

Expected: you see only your own check-ins, nobody can add, change or delete one for someone else, anon can't read any, visits can't be in the future, and a check-in photo must be in your own folder.

Chat photos, videos and group chats (update 17), after the same setup as update 5 (or after 10_friends.sql):

    psql -d t -f ../17_chat_snaps.sql -f chat_snaps_test.sql

Expected: only the people in a chat can see or add its files; a 👻 snap's file can't be deleted until it's opened, then the opener can delete it; "Save in chat" keeps it; in a group a snap goes only after every member has opened it; strangers can't read, write or add people to a group chat; notification kinds from other updates are kept.


Business pages and deals (update 12), after the plain setup:

    cat supabase_stub.sql ../setup.sql ../12_businesses.sql businesses_test.sql | psql -q -d t

Expected: 26 "ok" lines and ALL BUSINESS TESTS PASSED. New and renamed pages stay hidden until an admin approves, owners can't approve or feature themselves, strangers can't edit pages or post deals, deals end within 31 days, 3 pages per person and 20 running deals per page.
Report and block (update 20), after the same setup as update 5 (with or without 10_friends.sql, in either order):

    psql -d t -f ../20_report_block_1.sql -f ../20_report_block_2.sql -f ../20_report_block_3.sql -f ../20_report_block_4.sql -f report_block_test.sql

Expected: every line marked "(want N)" shows N. A block hides both people's profiles, posts, comments, likes, messages and notifications from each other and stops new messages; 3 reports hide a post; reports keep a copy of what was said; only moderators can list or act on reports, and nobody can make themselves one; a ban hides everything the person made and stops them posting; Undo brings it back; group posts stay members-only.

Notifications that bring people back (update 21), after the same setup as update 5 plus 10_friends, 16_events and 20_report_block_1..4:

    psql -d t -f ../21_notify_1.sql -f ../21_notify_2.sql -f ../21_notify_3.sql -f notify_test.sql

Expected: 27 "ok" lines and "0 failed of 27". Quiet hours hold likes and friend news overnight (Eastern, with daylight saving); friends hear about a friend's post once per 6 hours; likes and comments fold into one line that buzzes once and counts people, not taps; liking/unliking/liking doesn't re-notify; a 9th comment in a minute is refused; blocked and banned people notify nobody; nobody can write notifications or call the helpers from the app; at most 20 an hour from one person; only friends and family hear "going to" (past events never), with one more buzz at 3 friends; reminders go once; only the device's own account can forget it on sign-out.
Reposts, replies, hashtags, mentions and trending (update 22), after the update 20 setup (with 10_friends.sql):

    psql -d t -f ../22_reposts_1.sql -f ../22_reposts_2.sql -f ../22_reposts_3.sql -f reposts_test.sql

Expected: every line marked "(want ...)" shows that value. Only posts shared with everyone can be reposted (not friends-only, family group, or posts by someone who blocked you); a repost keeps no photo, place or group of its own and can't be pointed elsewhere; one plain repost each; hashtags come from the words; private hashtags never show in search or trending; one person posting a tag many times doesn't make it trend; a reply to a reply joins the same thread; mentions reach only people who can see the post, never blocked people, and at most 5 per post; making a post friends-only removes plain reposts of it.
Safety locks (update 30), after every update above (the stub's accounts are 30 days old unless a test says otherwise):

    psql -d t -f ../30_harden_1.sql -f ../30_harden_2.sql -f ../30_harden_3.sql -f harden_test.sql

Expected: every line starts with "ok". Server time can't be faked (so limits can't be dodged), photo links must be your own uploads, the clean-up only deletes the author's own files, a removed post stays removed, nobody lists other people's photos, friendships and blocks can only be checked about yourself, invite-code guessing stops after 10 wrong tries, names can't pretend to be Smokies Live or a moderator, posting floods stop at 30 an hour, and brand-new throwaway accounts don't count toward auto-hiding a post. Before update 30, most of these lines say FAIL.

For You feed (update 32), after the update 22 setup (with 21 and 30 in too):

    psql -d t -f ../32_for_you_1.sql -f ../32_for_you_2.sql -f for_you_test.sql

Expected: every line marked "(want ...)" shows that value (one ERROR line is expected: someone trying to write another person's signal). Friends-only and family posts only reach people who can already see them; blocked people disappear both ways; stories, reports and hidden posts are never ranked; a liked hashtag lifts new posts with it; stuffing 10 hashtags counts less; 5 throwaway accounts made today add almost nothing; one person posting 310 times gets at most 3 of the top 10; "show me less" hides a post; nobody can read anyone else's signals; signed out works with public posts only; at most 300 signals a day.

Photo check (update 33), after every update above:

    psql -d t -f photo_check_test.sql

Expected: every line starts with "ok" (the permission and policy errors it prints are the checks working). People can't read or feed the checker; a blocked file comes back to be deleted, its post is hidden, profile photo cleared and chat photo taken out; moderators get one note per person with the count; files swapped after their check are checked again; 3 catches in 30 days pause that person's uploads until a moderator presses Dismiss; the phone check tells moderators at the 3rd stop in a day; the database only starts GitHub when something new is waiting, at most every 90 seconds.
The server script itself: `python3 scripts/photo_check.py --local photo.jpg clip.mp4` prints what it thinks of local files (needs `pip install nudenet==3.4.2` and ffmpeg).

Invite links, badges and business QR scans (update 45), after the update 30 setup:

    psql -d t -f ../45_grow_1.sql -f ../45_grow_2.sql -f grow_test.sql

Expected: every line marked "(want ...)" shows that value (the "permission denied" errors are the checks working). A code is 6 letters and stays the same; a link shows only the inviter's first name; only a brand-new account (14 days) can be counted, once, never by yourself or across a block, at most 30 a day per inviter; joining makes you friends and tells the inviter; nobody can write invites or scan counts directly; scans count only for approved pages and only the owner sees them.
Sponsored posts (update 34), after the update 32 setup:

    psql -d t -f ../34_ads_1.sql -f ../34_ads_2.sql -f ../34_ads_3.sql -f ads_test.sql

Expected: 34 "ok" lines and ALL AD TESTS PASSED. Only a live business page can boost, only its owner, and only posts shared with everyone (never friends-only or family group posts); ads wait for a moderator and owners can't approve, mark paid or read the table beyond their own; distance, visitor/local and interest targeting work; a post made private later stops showing as an ad at once; blocks hide ads both ways; views and taps count once per person per day, never the owner's own, and nobody can read who saw an ad; 5 ads at a time per business; stopped ads disappear.

Owner dashboard and clean-up (update 50), after the same setup as update 5 plus 02, 03_push, 04, 17_chat_snaps and 20_report_block_1..4:

    psql -d t -f owner_test.sql

Expected: 23 "ok" lines (the permission errors it prints are the checks working). Opens are counted once a day per account, made-up towns can't flood the list, only moderators can read the page and it holds only counts, videos over a minute are refused, stories go after 24 hours, news after 7 days, sightings, trail reports and pets after 14 days (with their photos), opened snap files are deleted but saved ones stay, and people's own posts, memories, board posts and group posts are never touched.
Marketplace and public groups (updates 46 and 47), after every update up to 33:

    psql -d t -f ../46_market_1.sql -f ../46_market_2.sql -f ../47_public_groups_1.sql -f ../47_public_groups_2.sql
    cd supabase/tests && psql -d t -f market_groups_test.sql

Expected: ALL PASSED. Listings follow their post (blocked, reported and taken-down ones disappear), no links, no price games, renew stops at 30 days, new accounts get 3 a day; family groups can never turn public or be read by outsiders; public groups wait for a moderator, only members post, comment or like, there's no chat, nobody gets pinged for every post, removed people stay out, and a take-down stops posting.

Anyone can start a public group (update 48), on a fresh database after the update 46 and 47 files above (not after market_groups_test.sql):

    cd supabase/tests && psql -d t -f groups_open_test.sql

Expected: ALL PASSED. The 8 old starter groups and their posts go, groups that were waiting go live, family groups are untouched; a new public group is live right away but needs a day-old account, a real name nobody else uses, and at most 3 per person; renaming keeps it live and owners can't flip it private or undo a take-down; reports reach the moderator page, nobody can read who reported, and 3 different day-two-or-older accounts hide a group until a moderator brings it back.
One search for everything (update 44), after the update 30 setup above:

    psql -d t -f ../44_search.sql -f search_test.sql

Expected: every line marked "(want ...)" shows that value (one "permission denied for table hidden_hashtags" ERROR is expected: the app can't read the moderators' hidden list). Search only returns what the person could already open: family group posts for members, friends-only posts for friends, nothing from blocked (either way) or banned people, no taken-down posts, no stories; hashtag counts only count posts you can see, and tags moderators hid never show; signed out sees public posts only; wildcards, quotes and symbols can't widen a search; at most 40 results of a kind.

Local events for one family group (no new SQL; uses the group rules from update 3), after the same setup plus 10_friends, 20_report_block_1..4, 22_reposts_1, 44_search, 46_market_1 and 47_public_groups_1..3:

    psql -d t -f group_events_test.sql

Expected: a stranger can't post into the group; strangers, friends outside the group, signed-out people and search never see the family event; members see it; someone who leaves the group stops seeing it.

Safety check of 12/2 (update 60), after the full setup:

    psql -d t -f ../60_security_dec2.sql -f security_dec2_test.sql

Expected: every line starts with "ok": website notification sign-ups only go to real browser push services, odd phone tokens are refused, signed-out sign-ups stop at 300 an hour while existing ones can still refresh, one account keeps its newest 15 devices, the helpers can't be called directly, and "I'm going" links that run code are refused.

Upload and spam limits (update 61), after the full setup and ../61_limits_dec4.sql:

    psql -d t -f limits_dec4_test.sql

Expected: 5 "ok" lines: 150 files a day for a normal account, about 100 MB for a brand-new one, 20 groups even when added directly, 40 check-ins a day, server jobs unlimited.

Carousel posts + 4 posts an hour (update 62), after the full setup, ../61_limits_dec4.sql and ../62_posts_carousel.sql:

    psql -d t -f carousel_test.sql

Expected: 11 "ok" lines.
