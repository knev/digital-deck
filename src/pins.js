// The PIN of a deck: a few digits in front of it, for when others can reach Digital Deck
// on the network at home. It keeps out who happens to open the deck's address; it is not
// a login: it is kept as it is in the settings file, and crosses the network as it is
// typed. What a PIN protects, and when it is asked for, is said in decks.js and server.js.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const isPin = (value) => typeof value === 'string' && /^\d{4,12}$/.test(value);

// What the keys are made with: kept in the settings file, so that a window that was
// unlocked stays so when Digital Deck is started anew.
export const newSecret = () => randomBytes(32).toString('base64url');

// The key of a deck: what a window is given for the right PIN, and shows from then on
// instead of it. It is made of the deck's name and its PIN, with the secret: so it
// cannot be made by guessing PINs, and another PIN makes every key that was given out
// worth nothing.
export const keyFor = (secret, name, pin) => createHmac('sha256', secret).update(JSON.stringify([name, pin])).digest('base64url');

// Whether what was given is the key. (Told in the same time whatever was given.)
export function sameKey(given, key) {
  if (typeof given !== 'string') return false;
  const [a, b] = [Buffer.from(given), Buffer.from(key)];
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
