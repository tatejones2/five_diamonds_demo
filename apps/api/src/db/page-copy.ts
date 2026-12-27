// Starting text for the public pages. Only facts the site already holds: no history, rules, prices or
// sponsor packages until the owner supplies them. After seeding, staff edit these in Admin.
const FACEBOOK = 'https://www.facebook.com/5diamondstournamentbaseball';

export const PAGES: [key: string, title: string, body: string, seoDescription: string][] = [
  [
    'about',
    'About 5 Diamonds',
    `5 Diamonds Tournament Baseball runs weekend youth baseball tournaments in the Triad area of North Carolina.

## The 2027 season

The 2027 series runs on weekends from March through June at [New Market Civitan Park](/facilities/new-market) in Sophia, with divisions from 7U to 15U. [See every date](/tournaments).

## On this site

- **Before the event:** dates, divisions, entry fees and [ballpark directions](/facilities).
- **On game day:** schedules, scores, brackets and weather updates on [Game Day](/game-day).
- **For coaches:** one account to manage your teams, rosters and registrations.

Follow us on [Facebook](${FACEBOOK}) for the latest posts, or [send us a message](/contact).`,
    'Weekend youth baseball tournaments in the North Carolina Triad, with divisions from 7U to 15U.',
  ],
  [
    'rules',
    'Rules',
    `Rules can differ by event and age division, so they're posted with each tournament.

## Where to find them

1. Open your event from the [tournament list](/tournaments).
2. Look for event rules on its overview page.
3. Check your division on the same page for any rules specific to that age group.

If an event's rules aren't posted yet, or something isn't clear, [ask us](/contact?topic=registration) before the weekend.`,
    'Where to find the rules for each 5 Diamonds tournament and age division.',
  ],
  [
    'get_involved',
    'Get Involved',
    `There are a few ways to be part of a 5 Diamonds weekend.

## Bring a team

Find a weekend on the [tournament list](/tournaments) and check the divisions. When registration opens, a coach or team manager can sign up online. Have a question first, or more than one team to bring? Send us a message with your age group and the dates you're looking at.

## Help at an event

If you'd like to help run a tournament, tell us what you'd like to do and which weekends you're free.

## Support the tournaments

Businesses and organizations can read about [sponsorship](/sponsorship).`,
    'Bring a team, help at an event or support 5 Diamonds youth baseball tournaments in the Triad.',
  ],
  [
    'sponsorship',
    'Sponsorship',
    `Our tournaments bring youth baseball teams and their families to Triad ballparks. If your business or organization would like to support them, we'd like to hear from you.

## What to tell us

- The name of your business or organization, and its website
- Which [tournament dates](/tournaments) or age groups interest you
- How you'd like to help
- The best way to reach you

We'll reply to talk through what would work. Approved sponsors are listed on our [Partners page](/partners).`,
    'Support youth baseball tournaments in the North Carolina Triad as a 5 Diamonds sponsor.',
  ],
  [
    'media',
    'Photos & Video',
    `We don't have an album here yet. For now, the latest posts from 5 Diamonds are on our [Facebook page](${FACEBOOK}).

## Is your player in a photo on this site?

If you'd like a photo taken down, [contact us](/contact?topic=media) and tell us which page it's on.`,
    'Photos and video from 5 Diamonds tournaments.',
  ],
];

export const FAQS: [question: string, answer: string][] = [
  ['How do I register a team?', "Create a free account, add your team, then choose a division on the [tournament's page](/tournaments). You can register once that tournament's registration is open."],
  ["A tournament says it's coming soon. Can I sign up?", "Not yet. The dates are posted so you can plan ahead. You'll be able to register from the tournament's page when registration opens."],
  ['How much does it cost to enter?', "Entry fees are per team and depend on the age division. They're listed on each [tournament's page](/tournaments)."],
  ['Do I pay when I register online?', "No. Submitting a registration doesn't charge you. Payment is arranged separately."],
  ['What happens after I register?', "You'll see your team's status in your account: confirmed, held for review or on the waitlist. We also email you when it changes, unless you've turned those emails off."],
  ['What if my division is full?', "If the tournament has a waitlist, you can join it when you register. Your place in line shows in your account."],
  ['Can I register more than one team?', 'Yes. One account can manage several teams, and you register each one separately.'],
  ['Are player rosters public?', 'No. Rosters are visible only to the team manager and authorized tournament staff.'],
  ['Where do I find game times on game day?', 'Open [Game Day](/game-day), or open the tournament and choose Schedule. All times are Eastern.'],
  ['How will I know about rain delays?', "Check the Updates tab on the tournament's page. Active alerts also show on [Game Day](/game-day)."],
  ['Where are the ballparks?', 'Addresses and map links are on the [Facilities page](/facilities). Each tournament page lists the park it uses.'],
];
