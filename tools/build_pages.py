"""Build the plain info pages (about, guide, privacy, terms, rules, contact) from the text below.
Plain HTML that works without JavaScript, so search engines and Google AdSense can read them.
Run from the repo root: python3 tools/build_pages.py"""
import html
SITE = 'https://smokieslive.tech/'
EMAIL = 'smokieslive@offnon.net'
UPDATED = 'December 5, 2026'
NAV = [('about.html', 'About'), ('guide.html', 'Visitor guide'), ('rules.html', 'Community rules'), ('privacy.html', 'Privacy'), ('terms.html', 'Terms'), ('child-safety.html', 'Child safety'), ('contact.html', 'Contact')]

def page(fn, title, desc, body):
    nav = ''.join(f'<a href="{h}"{" aria-current=\"page\"" if h == fn else ""}>{t}</a>' for h, t in NAV)
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)} · Smokies Live</title>
<meta name="description" content="{html.escape(desc)}">
<link rel="canonical" href="{SITE}{fn}">
<meta name="google-adsense-account" content="ca-pub-5527056237364647">
<meta name="theme-color" content="#0d1411">
<link rel="icon" type="image/svg+xml" href="icons/logo.svg">
<link rel="stylesheet" href="pages.css?v=1">
</head>
<body>
<header class="pg-top"><a class="pg-brand" href="./"><img src="icons/logo.svg" alt="" width="34" height="34"><span>SMOKIES LIVE</span></a><a class="pg-open" href="./">Open the app</a></header>
<nav class="pg-nav" aria-label="Pages">{nav}</nav>
<main class="pg-main">
{body}
</main>
<footer class="pg-foot"><nav aria-label="Footer">{nav}</nav><p>Smokies Live is an independent local app for the Great Smoky Mountains and its towns in East Tennessee and Western North Carolina. It is not run by the National Park Service or any government agency. Questions: <a href="mailto:{EMAIL}">{EMAIL}</a></p></footer>
</body>
</html>
'''

P = {}
P['about.html'] = ('About Smokies Live', 'What Smokies Live is, who it is for, where its information comes from and how the app is kept safe.', f'''
<h1>About Smokies Live</h1>
<p class="pg-lead">Smokies Live is a free local app for the Great Smoky Mountains: a live 3D map of the park and its gateway towns, the news and weather warnings that matter where you are, and a friendly place for neighbors, families and visitors to share what's happening.</p>

<h2>Who it's for</h2>
<p><b>People who live here.</b> Sevierville, Pigeon Forge, Gatlinburg, Wears Valley, Townsend, Cosby, Kodak, Seymour, Strawberry Plains, Dandridge and the towns around them. Locals use Smokies Live to check the roads before driving the Parkway, see flood and fire warnings for their own town, find local deals, and keep up with family in private groups.</p>
<p><b>People visiting.</b> Over twelve million people visit Great Smoky Mountains National Park every year. Visitors use the app to see the weather on the peaks and in the valleys, which roads are slow, what's worth going to today, upcoming events, and where they are on the map.</p>
<p><b>People who love the mountains.</b> Hikers, photographers, anglers and wildlife watchers share trail conditions, sightings, sunrise and fog forecasts, and photos.</p>

<h2>What's in the app</h2>
<ul>
<li><b>A live 3D map.</b> Real satellite imagery for the current season, real terrain, more than 200,000 buildings, rivers, roads and trails, with clouds and rain drawn from the current weather.</li>
<li><b>Weather warnings first.</b> Alerts from the National Weather Service for the area you choose always sit at the top of the feed, above everything else, including ads.</li>
<li><b>Local news.</b> Headlines from trusted local outlets, collected automatically and linked back to the original story.</li>
<li><b>Rivers, roads and fires.</b> River gauges from the U.S. Geological Survey, traffic speeds, and satellite heat detections from NASA.</li>
<li><b>Posts from people.</b> Photos, short videos, stories, reports of road or trail problems, wildlife sightings, events and local business deals.</li>
<li><b>Private family groups and friends.</b> Posts shared with a family group or with friends are only ever seen by those people.</li>
</ul>

<h2>Where the information comes from</h2>
<p>The map is built from free public data: Sentinel-2 satellite imagery (European Space Agency, Copernicus), USGS 3D Elevation Program terrain and LiDAR, TDOT and USDA NAIP aerial photos, and building footprints from Overture Maps (OpenStreetMap and Microsoft). Live information comes from the National Weather Service, USGS Water Services, NASA FIRMS, the National Park Service, Open-Meteo and RainViewer. Traffic speeds come from TomTom. Each source keeps its own rights; the app credits them on the map.</p>
<p>Smokies Live is independent. It is not the official park app and is not run by the National Park Service, Sevier County or any town. For emergencies always call 911, and for official park closures check nps.gov/grsm.</p>

<h2>How the community is kept safe</h2>
<p>Everyone who posts agrees to our <a href="rules.html">community rules</a>. Every photo and video is checked for nudity before it can be shared, anyone can report a post, comment, message or account, three reports hide a post until a moderator looks at it, and people can block anyone. New business pages and every sponsored post are checked by a person before they appear.</p>

<h2>How it's paid for</h2>
<p>Smokies Live is free. It is paid for by local businesses that sponsor posts, and by ads from Google on the website. Sponsored posts and ads are always labeled "Sponsored", never appear above weather warnings, and are never placed beside family-group or friends-only posts. Businesses never learn who saw their ad, only how many people did. Read more in our <a href="privacy.html">privacy policy</a>.</p>

<h2>Get in touch</h2>
<p>Found a wrong place name, have an idea, or own a local business? See the <a href="contact.html">contact page</a>.</p>
''')

P['guide.html'] = ('Smokies visitor guide: weather, roads, safety and seasons', 'A local\'s guide to visiting the Great Smoky Mountains: seasons, weather in the mountains, driving, bears, rivers and flooding, and how to use Smokies Live.', '''
<h1>A local's guide to visiting the Smokies</h1>
<p class="pg-lead">The Great Smoky Mountains are the most visited national park in the country, and the towns at its edge are busy all year. A few simple things make a visit safer and much less stressful. This guide is written by people who live here.</p>

<h2>The mountains make their own weather</h2>
<p>The peaks of the Smokies rise more than 6,000 feet, about a mile above the towns at their feet. Mount Le Conte is 6,593 feet and Clingmans Dome, the highest point in Tennessee, is 6,643 feet. As a rule of thumb it is 15 to 20 degrees colder on the highest ridges than in Gatlinburg or Pigeon Forge, it is often windier, and it can be in a cloud when the valley is sunny. Snow and ice close Newfound Gap Road (US 441) over the crest several times each winter while the towns stay dry.</p>
<p>The famous "smoke" is mostly natural: the forest gives off moisture and natural compounds that make a blue haze, and on cool mornings fog settles in the valleys. Valley fog usually burns off by mid-morning. If you want a sea of clouds below you at sunrise, the best mornings follow a clear, calm, cool night after rain.</p>
<p>Summer afternoons bring thunderstorms that can build in minutes over the high ground. Start long hikes early and be off exposed ridges and balds by early afternoon if storms are forecast.</p>

<h2>The seasons</h2>
<ul>
<li><b>Spring (March to May)</b> is wildflower season. More than 1,500 kinds of flowering plants grow in the park. Weather swings widely, from warm days to late snow on the peaks.</li>
<li><b>Summer (June to August)</b> is warm and humid in the valleys and pleasant on the peaks, with afternoon storms and the biggest crowds. Synchronous fireflies put on their famous display near Elkmont in late May or June; viewing is by park lottery.</li>
<li><b>Fall (September to November)</b> brings fall color, starting on the highest ridges in early October and working down to the valleys by early November. October weekends are the busiest days of the year on the roads.</li>
<li><b>Winter (December to February)</b> is quiet and clear, with long views through the bare trees. Christmas lights in Pigeon Forge and Gatlinburg draw big crowds in November and December.</li>
</ul>

<h2>Driving and traffic</h2>
<p>The Parkway (US 441) through Sevierville, Pigeon Forge and Gatlinburg is the main road for the whole area, and it backs up badly on weekends, holidays and during events. Locals use the back roads, such as Veterans Boulevard and the Pigeon Forge and Gatlinburg bypasses, and plan big drives early in the morning. Inside the park, Cades Cove Loop Road is one-way and often slow; on some summer Wednesdays it is closed to cars so people can walk and bike. Cell service disappears in much of the park, so download what you need before you go.</p>
<p>Parking anywhere in the national park for more than 15 minutes needs a parking tag, sold by the park online and at visitor centers.</p>

<h2>Bears and wildlife</h2>
<p>About 1,900 black bears live in the park, and they also wander through Gatlinburg and the neighborhoods around it. Never feed a bear or leave food, coolers or trash where a bear can reach them, including in a car with the windows down. Stay at least 50 yards (half a football field) away from bears and elk. If a bear changes its behavior because of you, you are too close. Elk live in the Cataloochee valley and near Oconaluftee on the North Carolina side; they are largest and most aggressive in the fall rut.</p>

<h2>Rivers and flooding</h2>
<p>Mountain streams look gentle but rise fast. Heavy rain on the high ground can send a wall of water down the Little Pigeon River and its creeks within an hour, even when it isn't raining where you are. Never cross a stream on foot when the water is above your knees, never drive into water over a road, and move to higher ground at once if a flash flood warning is issued. The Pigeon Forge and Gatlinburg area has had serious floods, and Hurricane Helene in 2024 caused severe damage around the region.</p>

<h2>Wildfire</h2>
<p>Fall and early spring are fire seasons, when leaves are dry and wind is common. The 2016 Chimney Tops 2 fire spread into Gatlinburg in a single night. Follow burn bans, never leave a campfire, and sign up for local emergency alerts from Sevier County.</p>

<h2>Using Smokies Live on a visit</h2>
<ol>
<li>Choose "Visiting" when you first open the app, and pick the town where you're staying. The feed then shows weather warnings and news for that area.</li>
<li>Open the <b>Today</b> tab for the weather on the peaks and in the valley, a "worth going right now" list, traffic, tomorrow's sunrise and fog forecast, and events.</li>
<li>On the <b>Map</b>, turn on only what you want to see: traffic, river levels, webcams, trails or local businesses.</li>
<li>Share what you see with a report: a slow road, a closed trail, a bear jam. Reports fade away on their own after a few hours.</li>
</ol>
<p>Weather warnings in the app come from the National Weather Service and are shown first. In an emergency, always call 911.</p>
''')

P['rules.html'] = ('Community rules', 'The rules everyone agrees to when posting on Smokies Live, and how reports, moderation and sponsored posts work.', f'''
<h1>Community rules</h1>
<p class="pg-lead">Smokies Live is for neighbors, families and visitors to share what's happening in the mountains. Keep it kind, honest and safe for families. These rules apply to everything people post: photos, videos, stories, comments, messages, group posts, business pages and sponsored posts.</p>
<p class="pg-date">Last updated {UPDATED}</p>

<h2>Not allowed</h2>
<ul>
<li>Nudity, sexual content, or anything sexual involving minors (reported to the authorities, see our <a href="child-safety.html">child safety standards</a>).</li>
<li>Threats, harassment, bullying, hate speech, or attacks on people because of race, religion, nationality, disability, sex, sexual orientation or gender identity.</li>
<li>Graphic violence, gore, or content that encourages self-harm.</li>
<li>Illegal goods or services, drugs, weapons sales, and dangerous acts.</li>
<li>Scams, spam, fake accounts, pretending to be someone else, or pretending to be Smokies Live, a moderator, the park or a government agency.</li>
<li>False emergency reports or fake weather warnings.</li>
<li>Other people's private information, such as home addresses or phone numbers, without permission.</li>
<li>Photos or videos you don't have the right to share.</li>
<li>Feeding, baiting or harassing wildlife, or encouraging others to.</li>
</ul>

<h2>How it's enforced</h2>
<ul>
<li>Every photo and video is checked for nudity on your phone before it uploads and again on our server. Content that fails is removed automatically.</li>
<li>Anyone can report a post, comment, message or account. Nobody is told who reported. A post that several people report is hidden until a moderator reviews it.</li>
<li>Moderators can remove content and suspend or ban accounts. Bans hide everything the person posted.</li>
<li>You can block anyone. A block hides each of you from the other everywhere in the app.</li>
<li>Place names on the map can't be changed by the public. Tell us about a wrong name on the <a href="contact.html">contact page</a>.</li>
</ul>

<h2>Business pages, deals and sponsored posts</h2>
<ul>
<li>Business pages are checked by a person to belong to the real business before anyone else can see them.</li>
<li>Deals must be real and honored as written. Deals end on their own.</li>
<li>Sponsored posts must be honest, about the advertiser's own business, and suitable for families. Every sponsored post is reviewed before it runs and is labeled "Sponsored". Ads for adult content, gambling, weapons, tobacco, vaping, drugs or alcohol promotions aimed at minors, and misleading health claims are not accepted.</li>
<li>Only posts shared with everyone can be sponsored. Family-group and friends-only posts can never become ads.</li>
</ul>

<h2>Age</h2>
<p>You must be at least 13 years old to make an account.</p>

<h2>Report a problem</h2>
<p>Use the ⋯ menu on any post, comment or profile and choose Report. For anything urgent or a legal request, email <a href="mailto:{EMAIL}">{EMAIL}</a>. If someone is in danger, call 911 first.</p>
''')

P['privacy.html'] = ('Privacy policy', 'How Smokies Live collects, uses and protects information, including cookies, Google ads, location and private groups.', f'''
<h1>Privacy policy</h1>
<p class="pg-date">Effective {UPDATED}</p>
<p class="pg-lead">This policy explains what information Smokies Live ("we") collects when you use the website at smokieslive.tech and the Smokies Live phone app, how it's used, and the choices you have. In short: we collect only what the app needs, we never sell your personal information, private posts stay private, and businesses never learn who saw their ads.</p>

<h2>Information you give us</h2>
<ul>
<li><b>Account:</b> your email address (to sign in with a one-time link or code), your name, username, profile photo and bio if you add them.</li>
<li><b>What you post:</b> photos, videos, captions, comments, likes, stories, reports, check-ins, event plans, messages, and the place you attach to a post.</li>
<li><b>Groups and friends:</b> the family groups you make or join and the people you add as friends.</li>
<li><b>Business pages:</b> if you make one, the business details, deals and sponsored posts you create.</li>
<li><b>Messages to us:</b> anything you send when you contact us or report a problem.</li>
</ul>

<h2>Information collected automatically</h2>
<ul>
<li><b>Your area:</b> the home town you choose is saved on your device and used to show local weather warnings and news. When the app asks the server for things picked for you, it sends an approximate location (rounded to about a kilometer), not your exact spot.</li>
<li><b>Your exact location</b> is only used on your device to show you on the map, and only after you allow it. It is shared with other people only if you turn on location sharing with a family group, and that sharing ends on its own within 7 days or when you turn it off.</li>
<li><b>Activity in the app:</b> which posts you like, comment on, watch or ask to see less of, to put the For You feed in order for you. You can see why a post was picked from its ⋯ menu.</li>
<li><b>Notifications:</b> if you turn on notifications, a device token that lets us send them.</li>
<li><b>Sponsored post counts:</b> when a sponsored post is on your screen for a second or you tap its button, we count it once per day. If you're not signed in, a random ID stored on your device is used so the same phone isn't counted twice. Businesses only ever see totals.</li>
<li><b>Basic technical information</b> such as browser type and error logs from our hosting providers.</li>
<li><b>Device storage:</b> the app saves settings, your recent feed and map tiles on your device so it opens quickly and works with a weak signal.</li>
</ul>

<h2>How we use information</h2>
<ul><li>To run the app: show posts, messages, groups, the map and local information.</li><li>To pick posts and sponsored posts that fit you (by area, visitor or local, and interests).</li><li>To keep the community safe: check photos and videos for nudity, handle reports, and stop spam and abuse.</li><li>To send notifications you've turned on.</li><li>To show business owners how many people saw and tapped their sponsored posts (never who).</li><li>To understand, as totals, how the app is used and what it costs to run.</li></ul>

<h2>Who can see what you post</h2>
<p>Posts shared with everyone can be seen by anyone, including people who aren't signed in. Friends-only posts are seen only by your friends. Family-group posts and messages are seen only by members of that group or conversation. Private posts are never used in ads or shown beside them. People you block can't see your posts or profile.</p>

<h2>Advertising and cookies</h2>
<p>The website shows ads from Google AdSense, and local businesses can sponsor posts in the feed.</p>
<ul>
<li>Third-party vendors, including Google, use cookies to serve ads based on a user's prior visits to this website or other websites.</li>
<li>Google's use of advertising cookies enables it and its partners to serve ads to users based on their visit to this site and/or other sites on the Internet.</li>
<li>You may opt out of personalized advertising by visiting <a href="https://adssettings.google.com/" rel="noopener">Google Ads Settings</a>. You can also opt out of some third-party vendors' use of cookies for personalized advertising at <a href="https://www.aboutads.info/choices/" rel="noopener">www.aboutads.info</a>.</li>
<li>Learn how Google uses information from sites that use its services at <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">policies.google.com/technologies/partner-sites</a>.</li>
<li>Visitors from the European Economic Area, the United Kingdom and Switzerland are asked for consent before personalized ads are shown.</li>
<li>Local sponsored posts are chosen on our own server using your approximate area, whether you chose Visiting or I live here, and your interests. No information about you is given to the business.</li>
</ul>

<h2>Services we use</h2>
<p>We share information only with providers that help run the app, and only what they need: <b>Supabase</b> (database, sign-in, file storage), <b>GitHub</b> (website hosting and the server-side photo check), <b>Google</b> (AdSense ads, web fonts), <b>Firebase Cloud Messaging and Apple Push Notification service</b> (phone notifications), <b>jsDelivr</b> (map software), and map and weather sources such as <b>TomTom</b>, <b>Open-Meteo</b>, <b>RainViewer</b>, the <b>National Weather Service</b> and the <b>USGS</b>, which receive ordinary web requests for map tiles and data. We do not sell or rent personal information, and we do not share it for cross-context behavioral advertising beyond the Google ads described above.</p>
<p>We may share information if the law requires it, to protect someone's safety, or to investigate abuse, such as child exploitation, which we report to the authorities.</p>

<h2>How long we keep it</h2>
<p>Stories disappear after 24 hours, reports after a few hours to a day, wildlife sightings and lost-pet posts after two weeks, and disappearing photos in chats once they're opened. Your own posts, group posts and memories stay until you delete them. When you delete a post its photo or video is deleted too. Sponsored post view counts are deleted after 120 days. If you delete your account, your profile and posts are deleted.</p>

<h2>Your choices and rights</h2>
<ul><li>Edit or delete your posts and profile at any time.</li><li>Turn location, notifications and location sharing on or off in the app or your phone settings.</li><li>Hide any ad, or tap "Why you're seeing this ad".</li><li>Delete your account in the app (Profile, then Delete my account), or <a href="#delete">see other ways</a>. Ask for a copy of your information by emailing <a href="mailto:{EMAIL}">{EMAIL}</a>. Depending on where you live (for example California, Virginia or the European Union) you may have extra rights, which we honor for everyone.</li></ul>

<h2 id="delete">Delete your account</h2>
<p>In the app, open <b>Profile</b>, tap <b>Delete my account</b> at the bottom, and confirm. Your account, profile, posts, comments, likes, messages, family group memberships, check-ins, business pages and ads are deleted right away, along with your public photos and videos. This can't be undone. Posts you shared into a family group are deleted too.</p>
<p>Can't open the app? Email <a href="mailto:{EMAIL}">{EMAIL}</a> from the address you signed in with and we'll delete your account within 7 days. Server backups that may still hold a copy are cleared within 30 days.</p>

<h2>Children</h2>
<p>Smokies Live is not for children under 13, and we don't knowingly collect information from them. If you think a child under 13 has an account, email us and we'll delete it.</p>

<h2>Security</h2>
<p>Information is sent over encrypted connections. Database rules make private posts, messages and groups readable only by the people they were shared with. No system is perfect, so please use a unique email account and report anything suspicious.</p>

<h2>Changes</h2>
<p>If we change this policy we'll update the date at the top, and tell you in the app about important changes.</p>

<h2>Contact</h2>
<p>Email <a href="mailto:{EMAIL}">{EMAIL}</a>. Smokies Live, Sevierville, Tennessee, USA.</p>
''')

P['terms.html'] = ('Terms of use', 'The terms for using the Smokies Live website and app.', f'''
<h1>Terms of use</h1>
<p class="pg-date">Effective {UPDATED}</p>
<p class="pg-lead">By using Smokies Live you agree to these terms. If you don't agree, please don't use the app.</p>

<h2>Using Smokies Live</h2>
<p>You must be at least 13 to make an account, and you're responsible for what happens on your account. Follow our <a href="rules.html">community rules</a>. We may remove content or suspend accounts that break them.</p>

<h2>Your content</h2>
<p>You own what you post. By posting, you give Smokies Live a non-exclusive, royalty-free license to store, show and share it in the app to the people you chose, as long as it's on the app. Only post things you have the right to share.</p>

<h2>Not for emergencies</h2>
<p><b>Smokies Live is not an emergency service.</b> Weather warnings, river levels, fire detections, traffic and simulations come from public sources and models that can be late, incomplete or wrong. Flood and fire "what this means near you" views are estimates, not predictions or evacuation orders. Always follow official warnings, the National Weather Service, the National Park Service and local emergency officials, and call 911 in an emergency.</p>

<h2>Outdoors at your own risk</h2>
<p>Trail conditions, sightings and reports are posted by other people and may be wrong. Hiking, driving mountain roads and being near rivers and wildlife carry real risks. Use your own judgment.</p>

<h2>Businesses and sponsored posts</h2>
<p>Business owners are responsible for their pages, deals and sponsored posts being true and lawful, and for honoring their deals. We review sponsored posts before they run and may turn any down. Prices are shown before you send a post for review; payment is arranged after approval. Smokies Live isn't a party to deals between businesses and customers.</p>

<h2>Our content</h2>
<p>The Smokies Live name, logo and app design belong to Smokies Live. Map data belongs to its sources, credited in the app.</p>

<h2>No warranty and limits</h2>
<p>The app is provided "as is", without warranties of any kind. To the extent the law allows, Smokies Live isn't liable for indirect or consequential losses, or for anything arising from content posted by others or from relying on information in the app.</p>

<h2>Changes and ending</h2>
<p>We may change these terms and will update the date above. You can stop using the app and delete your account at any time.</p>

<h2>Law</h2>
<p>These terms are governed by the laws of the State of Tennessee, USA.</p>

<h2>Contact</h2>
<p><a href="mailto:{EMAIL}">{EMAIL}</a></p>
''')

P['contact.html'] = ('Contact', 'How to reach Smokies Live: questions, wrong place names, reports, business pages and advertising.', f'''
<h1>Contact us</h1>
<p class="pg-lead">Smokies Live is made in Sevierville, Tennessee. We read every message.</p>
<div class="pg-card"><b>Email</b><p><a href="mailto:{EMAIL}">{EMAIL}</a></p></div>

<h2>What to write about</h2>
<ul>
<li><b>A wrong place name or missing place on the map.</b> Tell us the name and roughly where it is. We fix names ourselves so they stay accurate.</li>
<li><b>Reporting content.</b> The fastest way is the ⋯ menu on the post, comment or profile, then Report. Email us for anything urgent or legal.</li>
<li><b>Your account and privacy.</b> Ask for a copy of your information or to delete your account.</li>
<li><b>Local businesses.</b> Make a free business page in the app (Today, then Local deals). To sponsor a post, open a post or deal on your page and tap Boost.</li>
<li><b>Ideas and problems.</b> Something not working on your phone? Tell us the phone and what happened.</li>
</ul>
<p>If someone is in danger, call 911. For official park information, visit the National Park Service at nps.gov/grsm.</p>
''')

P['child-safety.html'] = ('Child safety standards', 'Smokies Live standards against child sexual abuse and exploitation (CSAE): zero tolerance, how to report, how we act, and our child safety contact.', f'''
<h1>Child safety standards</h1>
<p class="pg-lead">Smokies Live has zero tolerance for child sexual abuse and exploitation (CSAE), including child sexual abuse material (CSAM). These standards apply to everything on Smokies Live: posts, photos, videos, stories, reels, comments, messages, chat photos, groups, profiles, business pages and ads.</p>
<p class="pg-date">Last updated {UPDATED}</p>

<h2>What is never allowed</h2>
<ul>
<li>Any image, video, drawing, AI-generated or other material that shows or sexualizes a minor (anyone under 18).</li>
<li>Grooming: an adult building a relationship with a minor for sexual purposes, including asking a minor for photos, to meet, or to move to another app.</li>
<li>Sexual comments about minors, sextortion, or threats to share images of a minor.</li>
<li>Trafficking or selling minors, or offering access to them.</li>
<li>Links to, requests for, or instructions for finding any of the above.</li>
</ul>

<h2>How to report</h2>
<ul>
<li><b>In the app:</b> tap the ⋯ menu on any post, comment, message or profile, choose <b>Report</b>, then <b>A child at risk</b>. Reports are private: nobody is told who reported.</li>
<li><b>By email:</b> <a href="mailto:{EMAIL}?subject=Child%20safety%20report">{EMAIL}</a>. Include a link or the account name if you can. Don't attach or forward the images themselves.</li>
<li><b>If a child is in immediate danger, call 911.</b> You can also report directly to the National Center for Missing &amp; Exploited Children (NCMEC) CyberTipline at <a href="https://report.cybertip.org/">report.cybertip.org</a> or 1-800-843-5678.</li>
</ul>

<h2>What we do</h2>
<ul>
<li>Every photo and video is checked for nudity on the phone before it uploads and again on our server. Content that fails is blocked.</li>
<li>Moderators review child safety reports before any other report. A post that several people report is hidden automatically until a moderator looks at it.</li>
<li>Confirmed CSAE content is removed and the account is banned. A ban hides everything the person posted and stops them from posting again.</li>
<li>We report apparent child sexual abuse material to NCMEC, as US law (18 U.S.C. 2258A) requires, and cooperate with law enforcement. We keep the evidence the law requires for an investigation and don't share it with anyone else.</li>
<li>You must be at least 13 to make an account. If we learn a child under 13 has an account, we delete it.</li>
<li>Anyone can block anyone. Family groups are private and only members can see them.</li>
</ul>

<h2>Child safety contact</h2>
<p>Our designated contact for child safety, CSAM prevention and law enforcement requests is the Smokies Live owner, at <a href="mailto:{EMAIL}">{EMAIL}</a>. We read every message and answer child safety reports first.</p>
<p>Smokies Live follows applicable child safety laws in the United States and every place the app is offered. See also our <a href="rules.html">community rules</a>, <a href="terms.html">terms</a> and <a href="privacy.html">privacy policy</a>.</p>
''')

for fn, (title, desc, body) in P.items():
    open(fn, 'w').write(page(fn, title, desc, body))
urls = ['', *P.keys()]
open('sitemap.xml', 'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{SITE}{u}</loc></url>\n' for u in urls) + '</urlset>\n')
open('robots.txt', 'w').write(f'User-agent: *\nAllow: /\n\nSitemap: {SITE}sitemap.xml\n')
print('built', len(P), 'pages')
