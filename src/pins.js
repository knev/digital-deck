// The PIN of a deck: a few digits in front of it, for when others can reach Digital Deck
// on the network at home. It keeps out who happens to open the deck's address; it is not
// a login: it is kept as it is in the settings file, and crosses the network as it is
// typed. What a PIN protects, and when it is asked for, is said in decks.js and server.js.
import { timingSafeEqual } from 'node:crypto';

export const isPin = (value) => typeof value === 'string' && /^\d{4,12}$/.test(value);

// Whether what was given is the PIN. (Told in the same time whatever was given of that length.)
export function samePin(given, pin) {
  if (typeof given !== 'string') return false;
  const [a, b] = [Buffer.from(given), Buffer.from(pin)];
  return a.length === b.length && timingSafeEqual(a, b);
}

// A wrong PIN is answered after `delayMs`, and one after the other, so that all the PINs
// there are cannot be tried in a moment.
export function openRefusals({ delayMs = 1000 } = {}) {
  let turn = Promise.resolve();
  return {
    wait() {
      turn = turn.then(() => new Promise((resolve) => { setTimeout(resolve, delayMs); }));
      return turn;
    },
  };
}
