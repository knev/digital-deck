// A time as a person writes it: an amount of seconds, minutes or hours. Digital Deck keeps
// a time in seconds; the Settings page shows and takes it in the unit that suits it. It
// runs in the page, and is tested by itself.

// The units a time can be written in, each with the seconds it holds, from the smallest.
export const UNITS = [
  { name: 'seconds', seconds: 1 },
  { name: 'minutes', seconds: 60 },
  { name: 'hours', seconds: 3600 },
];

// The seconds that `amount` of the unit called `unit` are. A part of a unit is taken to
// the thousandth of a second, which drops what the arithmetic of fractions adds (0.07
// hours would be 252.00000000000003 seconds) and keeps what the person wrote: a time
// that is no whole number of seconds stays that, for the server to refuse.
export function asSeconds(amount, unit) {
  const found = UNITS.find((each) => each.name === unit);
  if (!found) throw new Error(`${unit} is not a unit of time`);
  return Math.round(amount * found.seconds * 1000) / 1000;
}

// A time of so many seconds as an amount and the name of its unit: the largest unit that
// it is a whole number of, so that 600 is shown as 10 minutes and 90 as 90 seconds.
export function asAmount(seconds) {
  const unit = [...UNITS].reverse().find((each) => seconds % each.seconds === 0);
  return { amount: seconds / unit.seconds, unit: unit.name };
}

// How long something still has, as it is said: so many hours and minutes, a minute that
// has begun counting as a whole one, so that what is said is not over before it says so.
// Under a minute it is that. `ms` is the time in milliseconds.
export function leftSaid(ms) {
  if (ms < 60_000) return 'less than a minute';
  const minutes = Math.ceil(ms / 60_000);
  const so = (number, what) => `${number} ${what}${number === 1 ? '' : 's'}`;
  return [[Math.floor(minutes / 60), 'hour'], [minutes % 60, 'minute']].filter(([number]) => number > 0).map(([number, what]) => so(number, what)).join(' ');
}
