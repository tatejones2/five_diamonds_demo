# Staff Guide

How to run a tournament in the 5 Diamonds admin. Sign in at **/auth/login**, then open **Admin** in the
top bar. All times you enter are **Eastern Time**. Everything you change is recorded in the audit log
with your name.

## Before you start

- **Turn on two-factor authentication:** Account → Two-factor authentication. Required for staff at launch.
- **Roles:** a *super admin* grants roles under **Staff & roles**. People must create an account first (and verify it, when email verification is on).
  - *Tournament director:* everything for their assigned tournaments (or all tournaments if org-wide).
  - *Scorekeeper:* can enter scores only for games they're assigned to. Can't move games or change final results.
  - *Content editor:* pages, news, partners, staff directory, FAQs, inquiries.

## 1. Set up a tournament

1. **Venues & fields:** add each ballpark and its fields once. Tick "Show on public Facilities page" only
   when the address and directions are verified.
2. **Tournaments → New tournament:** title, dates, venues, registration window, roster deadline.
   - **Review mode** (pick before opening): *Manual review* holds each team's spot until you confirm it.
     *Auto-confirm* confirms instantly when there's room. This can't change after teams register.
   - Only enter **fee details**, **game guarantee**, **age cutoff** and **rules** the owner has confirmed. Blank ones aren't shown.
3. **Divisions:** add each age group with its entry fee, team limit and roster limits. Leave the team limit
   blank until it's decided; registration can't open without it. Leave tie-breakers empty until the
   owner signs off. Standings show "Unofficial" until then.
4. **Setup → Publish & open registration.** The event becomes public and teams can register.
   Not ready for teams? Choose **Publish, registration opening soon** to show the event first, then **Open registration** later.
5. **Status follows the dates.** Registration closes and the event shows as *In Progress* on its start date, and as
   *Completed* the day after it ends. If you cancel a published event, its page stays up with a cancellation message.

## 2. Manage registrations

**Registrations** tab: search by team, reference number or manager email. **Status** changes need a reason,
which the coach sees. Confirming a waitlisted team into a full division requires the **capacity override**
box (logged). **Export CSV** is logged too. **Payment:** until online payment is set up, record offline payments
as "Paid (Verified by Staff)". "Paid (Verified)" is reserved for confirmed online payments.

**Roster deadline:** at the deadline (or when you press **Lock rosters now**), each team's submitted roster is
frozen for this event. Coaches can still edit their team, but changes don't apply to this event. To make an
approved change after the lock, open the registration's roster and save with a reason.

## 3. Build the schedule

**Schedule** tab:
- **Board** view: pick a day, then click **+** in a field/time cell to add a game there. Adjust the time slot
  settings to match your game length + turnaround.
- **List** view: edit, duplicate or delete games, and see problems per game.
- Games stay in **draft**. Families see nothing until you publish.
- **Errors** (red) block publishing: field double-booked, team in two games at once, missing time/field/team,
  team not confirmed in the division. **Warnings** (yellow), such as short field turnaround or short team rest,
  can be acknowledged.
- **Preview & publish:** review the added/changed/removed counts, acknowledge any warnings, and publish.
  If someone else edited the draft after your preview, you'll be asked to review again.

## 4. Brackets

**Brackets → Generate by age division** (also on the public tournament page's Brackets tab when you're signed in as
an admin) lists every division with its status: Not generated, Draft or Published. **Generate bracket** builds that one
division's pools, bracket and game times from its confirmed teams. No other division changes. Admins only.

You choose:

- **Fields:** only the ones you check are used. Add or turn off fields in Venues & fields.
- **Earliest start time** for each day, and the latest time a game may start (8:00 PM unless you change it).
- **Minutes between starts:** one number for the whole division. At 90, a field starts games at 8:00, 9:30, 11:00. It
  includes any field turnaround set on the tournament. Divisions can share a field; games already there count as taken,
  including those of another tournament at the same park.
- **Format**, below. Your settings are remembered for next time.

- **Pool play, then single elimination, no consolation** (default): pool games on every day but the last, bracket on the
  last day (Saturday and Sunday for a weekend event). You choose 2 or 3 pool games per team and whether everyone or
  only the top 8, 4 or 2 make the bracket. One bracket loss and a team is done.
- **Pool play, then single elimination with consolation**: the same, but a team that loses its first bracket game plays
  one consolation game; a team that wins and then loses is done. With byes, round 2 losers join the consolation games
  when it may be their first game, so in those brackets a few teams can play one extra.
- **Single elimination**, **double elimination**, or **round robin** (no bracket).

**Preview** shows every matchup, field and start time; nothing is saved yet. If the games don't fit, it says which ones,
and nothing can be saved until you add fields, start earlier or shorten the time between starts. **Save as draft** checks
again, and stops if something changed since the preview. Then check the Schedule tab and publish the schedule.

**Generating again** replaces that division's games and bracket, after you confirm. If they are already public, families
keep seeing the old version until you publish the schedule, which switches the games and bracket together. Publish before
play starts: the old games can't be scored once a replacement is saved. You can't generate again once a game is live or
has a score.

After pool play, open the bracket and use **Fill seeds from standings** (record across the
whole division, then fewest runs allowed, then most runs scored, unless you set other tie-breakers), check the order, **Save seeds**, then
**Publish bracket**. Formats without pool play are seeded in registration order; change the seeds if you like.

In double elimination, losers move to the losers bracket automatically. If the undefeated team wins the
championship, "Championship Game 2" is canceled for you; if they lose, it stays on.

**New bracket** builds one empty bracket by hand: choose the division, format and number of teams. Byes go to the top seeds automatically.
Assign seeds (your call while standings are unofficial), then **Schedule game** for each matchup and
**Publish bracket**. Bracket games appear in the Schedule tab and go public with the next schedule publish.
Consolation games come with the generator only.

## 5. Game day

- **Score entry** (sidebar) lists games you can score. Use the +/− buttons and set the status. **Finalize game**
  publishes the result right away and, in brackets, advances the winner.
- **Moving a game** (directors): open the game → "Move or delay this game", give a reason. Conflicts are
  checked before the change goes live.
- **Correcting a final** (directors only) requires a reason. If later bracket games already have results,
  you must choose **Reset later games** (clears them; they must be re-entered) or **Keep later results** (logged override).
- **Assign a scorekeeper** at the bottom of the game page (they need the Scorekeeper role first).

## 6. Weather and notices

**Notices → New notice:** choose severity (*Critical* shows a red alert banner), what it applies to (whole
tournament, a division, venue, field or game), headline and details, and tick affected games so they're
highlighted on schedules. Publishing is immediate. Opted-in coaches also get an email, but **the website is
the source of truth** if email is delayed. When the situation ends, press **All clear** with a short message. The
notice moves to the Updates history.

## 7. Content (editors)

**Pages:** edit in Markdown, preview, save a draft, then publish. Privacy, Terms and Accessibility stay hidden
until "Owner and counsel have approved this text" is ticked. **Partners** appear only when *Published* and
*Owner approved*. **Staff directory** contact details appear only with that person's permission.
**Inquiries:** the number on the tab counts messages no one on staff has opened. Opening the page clears it for everyone;
set a message back to *new* to keep it as a reminder.
Don't reference affiliate organizations (including Perfect Game) without owner confirmation.

## 8. Homepage photos (admins)

**Homepage photos** controls the slideshow at the top of the homepage. Changes appear right away.

- **Add photos:** JPG, PNG or WebP, up to 15 MB each. iPhone HEIC photos must be saved as JPG first. You can describe a photo for
  people using a screen reader; visitors don't see it. Only resized copies are kept, without location data, so keep your originals.
- **Edit:** change the description, mark it as a demo photo, and choose the part to keep in view when it's cropped.
- **Move up / Move down** set the order. **Hide** takes a photo off the homepage; **Delete** removes it for good.
- With no visible photos, the homepage shows the logo on light blue.

Demo photos: put files named `demo-01` to `demo-06` in the `demo-photos` folder and run `npm run photos:demo`. Each name is
imported once, so running it again never adds a duplicate or brings back one you deleted.

Only use photos you have permission to publish, especially of children.

## Privacy reminders

Anyone can open a confirmed team from a tournament's Teams tab and see its roster: player names and jersey
numbers only. To hide them for a tournament, turn off **Show registered team names publicly**. Collect only player names and jersey numbers. Don't paste players' personal
details into notices, news or inquiries. Viewing a roster as staff is logged.
