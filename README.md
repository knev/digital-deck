# Digital Deck

A small local app that shows the pictures of one or more folders on a web page, one after the other, on the whole of the screen. It shows several *decks*, each with folders of its own, at an address of its own that never changes: `/personal/`, `/work/`.

It runs on Node.js (22.13 or newer) with no dependencies. Pictures of a kind that a browser cannot show (HEIC, RAW) take a tool of the computer, where there is one: see [HEIC and RAW](#heic-and-raw-pictures-a-browser-cannot-show).

| Start | Address | Keeps |
|---|---|---|
| `npm start` | http://127.0.0.1:3300 for the decks, and each deck at its name: http://127.0.0.1:3300/personal/ | the decks and their settings: of each the picture folders, the time per picture, the order (`data/deck.settings.<computer>.json`) |

The pictures themselves are only read, until a person asks for something else. Three things write in a picture folder: *Exclude* keeps the list of the excluded pictures at the top of the folder, in a hidden file; *Delete* moves a picture's file out of the way, into a hidden folder there (see [Pictures that are excluded or deleted](#pictures-that-are-excluded-or-deleted)); and the buttons that rotate a picture write its file anew, and move the one that was into that same folder (see [Rotating a picture](#rotating-a-picture)). Nothing is ever erased.

`npm run dev` runs Digital Deck for working on it: as `npm start` does, and started anew whenever a file of it changes (`src`, `public`, `package.json`). Digital Deck reads its pages once, when it starts, and serves them as they were then for as long as it runs: a page is so of the app that answers it, and not newer than the code it asks (a page that was read from the disk when it was asked for could ask the app that runs for what that one does not know yet). What is changed of the app, a page or a style as much as the server, is there once the app is started anew; and a page of a deck that is open loads itself anew when the app was. So with `npm run dev` a file is changed, and the pages that are open are the new ones by themselves; with `npm start`, Digital Deck is started anew by hand.

`npm test` runs the tests. The tests do not run the pages' scripts; `npm run check:pages` does: it opens the pages of Digital Deck, which has to be running, in a headless Chrome and reports a script that threw, an error on the console or a request that failed. It only looks, and clicks what changes nothing.

## Decks

One Digital Deck shows several decks, so that there is no need to run it more than once.

- **`/` is the page of the decks:** it lists them, adds one, renames one and takes one away. A new deck has no folders yet; they are set on its Settings page. The address of a deck, in the list, opens the deck in a tab of its own.
- **A deck is at its name:** `/personal/` shows its pictures and `/personal/settings` is its Settings page. The name is part of the address, so it is small letters, digits and dashes, 32 at most, starting with a letter or a digit. `api` is not a name: it is an address of Digital Deck itself.
- **Each deck has its own** picture folders, time per picture and order, and is played by itself: which picture is on screen, the round that is on, how often each picture came up, and whether the pictures are held. Every screen that shows a deck shows the same picture. Two screens that are to show different pictures show two decks.
- **All decks share** the tools that convert pictures and the copies they make, and the pictures on the disk: two decks may show the same folder. Which pictures are excluded is kept in the picture folder, not with a deck: a picture that is excluded in one deck is excluded in every deck that shows its folder. One that is *deleted* is moved away, and so is gone from all of them.
- **Renaming a deck** gives it another address, as its name is its address: a screen that shows it has to be given the new one, and the old one answers that there is no such deck. All that was set of the deck stays, and what its screens showed is kept.
- **Removing a deck** takes its settings away, after a question. The pictures and their folders are not touched.
- **`/personal` without the `/` at its end** leads to `/personal/`.
- **An address at which there is nothing** (a deck that is not there, or what was at the top before there were decks: `/settings`) shows a page that says so, with the decks there are and the way to their pictures and Settings. A script that asks is told the same in JSON.
- **A deck can have a PIN** in front of it: see [A PIN in front of a deck](#a-pin-in-front-of-a-deck).

## The page of a deck

`/personal/`, the address of a deck, shows it: the pictures of the folders that are set for it, one picture, as large as fits the window whole, on black, and after its time the next one fades in. (A deck may do something about the dark, under *Display*: stretch a picture to the window, or crop it to the window, each within a maximum. A deck that has a *Target Resolution* there puts its pictures in a space of that many pixels, not in the window as it happens to be. And a deck that is set to *Side-by-side* shows two pictures at a time, where one of them would leave the screen dark and a second fits there: see below.)

**Its address stays as it is.** A picture is changed in the page: nothing is added to the address, and nothing leads on to another one. A screen that is pointed at `http://<the computer>:3300/personal/` once stays there.

**A deck is played on the server, and its screens follow.** Which picture is on screen, and when the next one comes, is not for a page to say: there is one playing of each deck, on the server, and a page of the deck asks every second what is on screen, and shows that. (It asks again right when the time of the picture is up, so the picture changes on time.) So every screen that shows a deck shows the same picture, at the same time; a screen that is opened, or loaded anew, shows the picture that is on screen; and what happens elsewhere reaches a page that is open, without anyone touching the screen:

- what was changed under Settings is taken up within a second (the picture that shows stays for its time, and shuffled, the round goes on). When it is the Ken Burns effect that was changed, switched on or off or given another zoom or speed, the picture that shows is set moving anew, or still, at once;
- a picture that is excluded or deleted while it is on screen gives way within a second, to the one that came after it (shuffled, to another), on the screens of every deck that shows it;
- pictures that were put into a folder, or taken out of it, are in the deck or out of it within a minute: the folders are looked through once a minute, and at once when something of the deck was changed;
- a control that is pressed, on any screen of the deck or under Settings (the picture before, pause, the next picture), is done on every screen within a second;
- when Digital Deck was started anew, or another version of it runs, the page loads itself anew, from the same address. A page that is open is of the app it was loaded from: after an update it would go on as it was, and show what the new app says as the old one did (one picture, say, where two are side by side). So a screen that is left open needs nobody to load its page anew;
- while the app does not answer (it is being restarted), the page stays as it is and asks again. Digital Deck that is started anew goes on where it was: with the picture that was on screen, and the round that was on.

A picture comes when a screen asks: while no screen shows a deck, the deck stays where it is.

With what is on screen, a page is told how the deck is shown on a screen, as it is set (`display`, in the answer to `api/playing`: the Target Resolution and its border, Fill Screen and Crop with their maximums, the Ken Burns effect and its numbers). Which settings those are, the settings say themselves (`src/deck-settings.js`, where each of them is marked `display`), and what is set of a deck is handed on as it is: to the playing of the deck, and of that to the page. So a setting of the display is named where it is defined, where it is used, and on the Settings page, and nowhere on the way.

**The controls** show while the pointer moves or the screen is touched, and go, with the pointer, after three seconds:

| Control | Key | Does |
|---|---|---|
| ‹ and › | ← and → | the picture that was on screen before, the next picture |
| pause | space | holds the picture that shows, as it is (it does not move either); again, and the deck goes on |
| full screen | f, or a double click on the picture | the page takes the whole screen; again, or Esc, gives it back |
| settings | | opens Settings |

A control is pressed for the deck, not for the one screen: every screen that shows the deck does the same.

**The same three are under Settings**, in the section *On screen*, over the pictures that were on screen last: the picture before, pause, and the next picture. So a screen can be led from another device, a phone say, with the pictures it shows listed under the buttons.

- **Going back** is to what was on screen before, picture by picture, also past the start of the round that is on; going on from there comes forward through the same pictures before a new one comes. The last 500 are remembered while Digital Deck runs, and after it was started anew, those of the round that is on. Before the first that is remembered there is, in their own order, the picture before it in the order; shuffled, there is none.
- **Pause** holds the picture on every screen of the deck; Settings says *Paused* meanwhile. The picture before and the next one are gone to while the pictures are held, and stay. Digital Deck that is started anew lets the pictures go on.
- **Full screen is not among them:** a browser lets a page take the screen only at a click or a key on that screen itself.

### Full screen

- **By hand:** the full screen button, `f`, or a double click. A browser allows a page to take the screen only at a click or a key, never by itself.
- **A screen that starts by itself** (a television, a small computer behind a display): start the browser in its kiosk mode with Digital Deck's address, for example `chromium --kiosk http://<the computer>:3300/personal/` or `firefox --kiosk http://<the computer>:3300/personal/`. The page then has the whole screen from the start; left alone it shows nothing but the picture.
- **A phone or a tablet:** put the page on the home screen (*Add to Home Screen*). Opened from there it has no browser around it. (Where a browser does not let a page take the screen, as on an iPhone, the page has no full screen button.)

## Settings

`/personal/settings` for the deck called personal: each deck has a Settings page of its own, also reached from the deck's controls and from the page of the decks.

At the left of the page is the menu: the pages of the deck, and the way to the decks. The button with the three lines, before the title, puts it away and brings it back; put away, the settings have the whole width. The browser keeps which it is, for every page of Digital Deck and for the next time: it is of that browser, so a tablet can have the menu put away and a computer not. (In a window with no room for the menu beside the settings, a phone's, it is over them.)

| Setting | What it is |
|---|---|
| Picture folders | The folders whose pictures are shown, one on each line. A folder is meant alone, with the pictures that are in it itself: `~/Pictures/Holiday`, or the same with `/*` after it. With `/**` after it, the pictures in the folders in it are meant too, however deep: `~/Pictures/Holiday/**`. Each is written as a full path, a path relative to the app's folder, from the home folder with a leading `~`, or with `$VAR` from the environment. A space in a path needs no quotes; a path that is in quotes, as a shell wants it, is read without them. Under the box, each folder is listed with where it is on this computer and how many pictures it holds, or with what is wrong with it. A folder need not be written: *Browse…*, once *Edit* is pressed, goes through the folders of the computer that Digital Deck runs on, from the home folder (or the folder that `DECK_BROWSE_FROM` names). It shows the folders in a folder, each a press away, the way up, and how many pictures the folder has itself. *Choose this folder* writes it under the folders that are in the box, with `/**` after it when *With the pictures of the folders in it* is ticked; it is a folder of the deck once that is saved. This is for where a path cannot be copied from: Digital Deck runs on another computer than the browser. |
| Display: Target Resolution | The resolution of the screen that the deck is made for (`targetResolution`: a `width` and a `height`, each a whole number of pixels from 1 to 16384; none until it is set): two numbers with an x between them, the width first, so `2160 x 3840` for a 4K screen that stands upright. *Edit*, at the foot of the section, opens all of Display but its two switches, *Show Border* and *Side-by-side*: these two, and under them the two boxes to tick with their maximums. *Save* takes all of it or, when something of it cannot be, none. The two numbers are a resolution together: both, or neither. The pictures of the deck are then put in a space of that many pixels, the *stage*, and not in the window as it happens to be: every screen shows the stage as large as fits its window whole, in the middle of it. On a screen of that resolution, in full screen, the stage is the screen; in any other window it is smaller or larger, and the window is dark beside it where its shape is another. So the deck looks the same wherever it is opened, a laptop or a phone included: what is dark beside a picture, which pictures are stretched or cropped and what is cut away of them, and how far a picture moves (the speeds of the Ken Burns effect are then in pixels of the stage). With none set, the stage is the window of the browser, whatever its size. A page cannot change the resolution of a screen or the size of its window: it is only what the page draws in that goes by the numbers. |
| Display: Show Border | The switch behind the two numbers of the *Target Resolution* (`showBorder`; off until it is switched on). Where a window is another shape than the space of the target resolution, what is outside that space is dark, as the space itself is where a picture does not reach. Switched on, what is outside is grey, in slanting stripes: it is seen where the screen of that resolution ends, and what is dark within it is what that screen shows dark. On that screen itself, in full screen, there is nothing outside, and without a target resolution there is not either. It is stored as it is flipped, as *Shuffle* is, and the screens of the deck follow within a second: it is one of the two things of Display that *Edit* does not open. |
| Display: Side-by-side | The switch behind *Show Border* (`sideBySide`; off until it is switched on; switched on only where the deck has a *Target Resolution*, as the screen that two pictures are put on is the space of that: pressed without one, the switch is not switched on, and says under it that it takes one. And it is switched off with a target resolution that is taken away: when its two numbers are erased and saved). Switched on, a picture that leaves the screen dark is given a second picture there, where one fits: under it where it is as wide as the screen, beside it where it is as high. The two are one step: they come on screen together and go together, for the time of one picture. See [Two pictures side by side](#two-pictures-side-by-side). It is stored as it is flipped. |
| Display: Fill Screen | A box to tick, with the box of its maximum behind it (`fillScreen`, not ticked until it is; `fillScreenMaxPercent`, a number from 0 to 100, none until one is written). Not ticked, and with *Crop* not ticked either, every picture is shown whole, as large as fits the stage (the space of the *Target Resolution*; without one, the window), and the stage is dark where the picture does not reach. Ticked, a picture is stretched to the stage: it stays as it is the way it reaches the edges, and is made higher, or wider, the other way, until the dark is gone. Nothing of it is cut away; what is in it is as much higher, or wider, as the picture is. The maximum is how much of the stage may be dark to be filled so, in percent, both sides together: a photo of 3 by 4 that stands upright on a screen of 2160 x 3840 is 2880 high and leaves 960 of the 3840 dark, 480 over it and 480 under it, which is 25. A picture that leaves more dark than the maximum is not stretched at all. With no maximum there is no limit. The box and its maximum are changed with *Edit* at the foot of the section, as the rest of Display is, and stored with *Save*; the screens of the deck follow within a second. The small pictures under Settings, and a picture that is opened by itself, are whole all the same. |
| Display: Crop | A box to tick under *Fill Screen*, with the box of its maximum behind it (`crop`, not ticked until it is; `cropMaxPercent`, a number from 0 to 100, none until one is written). Ticked, a picture is made larger, in its own shape, until the dark is gone, and what of it is outside the stage then is cut away, the same on both sides. The maximum is how much of the picture may be cut away so, in percent: the same photo, as high as the screen, is 2880 wide, of which 2160 are shown and 720 cut away, 360 on each side, which is 25. A picture that would lose more than the maximum is not cropped at all. With no maximum there is no limit. |
| Display: the two together | *Fill Screen* comes first. A picture that is within its maximum is stretched; one that is not is cropped, where it is within the maximum of *Crop*; and otherwise it is shown whole, with the dark beside it. For one picture on one stage the two numbers are the same (how far apart the two shapes are: `apartPercent` in `public/fit.js`), so with both ticked *Crop* does something where its maximum is the larger: with 10 and 30, a picture that is up to 10 apart is stretched, which is hardly seen, one up to 30 is cropped, and one further apart is whole. On an upright screen of 2160 x 3840, a photo of 2 by 3 that stands upright is 15.6 apart, one of 3 by 4 is 25, and one of 4 by 3 that lies is 57.8. |
| Timing: time per picture | How long a picture is shown: an amount in seconds, minutes or hours, from one second to 24 hours. 10 seconds until it is set. It is kept in seconds (`secondsPerPicture`, a whole number of them) and shown in the largest unit that it is a whole number of: 120 minutes come back as 2 hours, and 1.5 hours as 90 minutes. |
| Timing: Ken Burns, on or off | The switch after the name turns the effect on and off (`kenBurns`; on until it is switched off). Switched off, every picture stands still, and the zoom and the two speeds are kept as they are for when it is switched on again. It is stored as it is flipped, as *Shuffle* is: it needs no *Edit*, and leaves alone what is being written in the fields. |
| Timing: Ken Burns, zoom | How much larger a picture is shown while it moves than it is shown standing still, in percent: a number from 0 to 100, 15 until it is set. The zoom is of the picture, not of the window: with 10 a picture is a tenth larger than the window shows it whole, whatever its shape, and no more than 10 parts in 110 of it are out of view at a time. (A picture that is stretched or cropped to the stage is a tenth larger than it fills the stage: no more than 10 parts in 110 of what was in view are out of view.) It is also how far the picture goes: each way, as far as the zoom makes what the window shows of it larger that way. More zoom is further to go, and less of the picture in view at a time. |
| Timing: Ken Burns, horizontal and vertical | How fast a picture moves while it is shown, across and up and down, each in pixels per second (px/s): a number from 0 to 1000, parts of a pixel allowed, 0 until it is set. A picture that is given a speed is shown larger, by the zoom, and that size all the way; each way it is moved from one end of its way to the other, starting at an end that chance picks, then back, and so on for as long as it shows: the Ken Burns effect, after the film-maker. Every part of the picture moves at the speed that is set, the same all the way; the two ways go each by itself. One way takes the length of the way divided by the speed: on a screen 1080 high with a zoom of 4, a picture goes 43 pixels up and down, which is 7 seconds at 6 px/s. With no speed, or no zoom, pictures stand still. Movement stops while the deck is paused, and pictures stand still on a computer that is set to reduce motion. |
| Order | *Shuffled* (as it is until set): an order of chance, in which every picture comes once before any comes again, and a new round does not open with the picture that ended the last (nor with either of two that ended it together). A round is gone on with, not started anew, when the deck is changed (a picture excluded, a setting saved, a picture put into a folder), when a screen is loaded anew, and when Digital Deck is started anew: the pictures that were shown in it do not come again until the others have. The round is the deck's, kept on the server, and the same for every screen (see [What a deck has shown](#what-a-deck-has-shown)). Otherwise folder by folder, in the order of the names (`IMG_9` before `IMG_10`), a folder's own pictures before those of the folders in it. |

- **Under *Order* is the deck as a map:** a square for each picture, folder by folder in the order of the names, all of one size. A square is grey until its picture was shown in the round that is on, green once it was, and outlined in red while the picture is on screen: of two that are side by side, both. The square of the picture on screen fills with green from its top as the time of the picture runs out, and is all green when the time is up: the server says with the map how much of the time is left, of how much, and the page fills the square from there. While the pictures are held it is empty, as no time runs, and a picture that is let go has its time again. (With no screen open nothing moves on: the square of the picture that was on screen last fills, and stays full.) The number in it is how often the picture came up (from a thousand on, in thousands). Shuffled, the green comes in at places of chance; in their own order, from the first square on. Over the map is said how many pictures the deck has and how many were shown in the round; where the pointer rests on a square, the file of its picture and how it stands; a press on a square opens the picture. The map is as wide as there is room and as high as its squares make it: nothing is made smaller and nothing is scrolled to. It is asked for every three seconds.
- **What could not be done is said where it was asked for:** a setting that *Save* could not take says why right under its *Edit*, *Cancel* and *Save*, and what could not be done under *PIN* (a wrong PIN, say) is said under the buttons there. The page is long, and its top is out of view from most of it. (What a switch, the lists of pictures or the controls could not do is said at the top of the page.)
- **Timing is changed as a whole:** one *Edit* at its foot opens the time per picture and the three of the Ken Burns effect, which are on one line (zoom, horizontal, vertical), and *Save* takes all of them or, when one cannot be, none. The switch of the Ken Burns effect is by itself: flipped, it is stored.
- **Each way, a picture goes as far as the zoom makes it larger that way:** with a zoom of 4, by 4 of a hundred of its width across, and of its height up and down. Where the picture fills the window, that is exactly what of it is outside the window: it is moved behind the window, and no edge of it comes into view. Where it does not, it is moved between the dark beside it: a photo is less wide than a wide screen, and goes across between the dark at its sides, all of its width in view. So a speed that is set does something to every picture, and nothing more is out of view than the zoom says. A picture that is stretched or cropped to the stage (*Display*) fills it both ways, and is moved behind it both ways, as far as the zoom makes what the stage shows of it larger: what was cut away of it is not moved into view. (Two other ways were tried, and taken back. A picture that moved only where some of it was outside the window did not go across at all when it was a photo, whatever its speed across. A picture made wider than the screen, to have that room, lost a third of its height for it, an upright one nearly two thirds: heads, mostly.) Less than a pixel is nowhere to go, and the picture does not move that way.
- **What a picture is:** a file whose name ends in one of the endings in `PICTURE_TYPES` (`src/pictures.js`), the kinds a browser shows, or in one of the endings of a kind that is converted on this computer (HEIC, RAW: see below). The Settings page lists the endings that count now, under *Supported file types*. Other files are passed over.
- **What is left out:** files and folders whose name starts with a dot. That is where sync programs keep what was deleted (`.sync`, `.stversions`), and where thumbnails are.
- **Links are not followed**, neither to a folder nor to a picture. A picture folder may itself be reached by one.
- **No picture is taken twice:** a folder is not there twice, and not inside a folder that is meant with the folders in it (`/**`), as its pictures would then come twice as often. Inside a folder that is meant alone it is fine: `~/Pictures` and `~/Pictures/Holiday/**` share no picture.
- **Stars mean something only at the end, after a `/`.** Anywhere else a star is part of a name: there are no patterns such as `2026-*`.
- **A folder has to be there when it is set.** Save refuses one that does not exist or cannot be read, and says which.

The decks and their settings are kept in one small file, per computer: `data/deck.settings.<computer>.json` in the app's folder, or the file that `DECK_SETTINGS` names. Each deck is under its name. The file can also be written by hand, while Digital Deck runs:

```json
{
  "decks": {
    "personal": {
      "pictureDirs": ["~/Pictures/Holiday/**", "$PHOTOS/Family"],
      "secondsPerPicture": 10,
      "kenBurns": true,
      "kenBurnsZoomPercent": 15,
      "kenBurnsHorizontalPixelsPerSecond": 12,
      "kenBurnsVerticalPixelsPerSecond": 0,
      "shuffle": true
    },
    "work": {}
  }
}
```

A file that holds something that cannot be is an error: Digital Deck does not start on it, and says what is wrong and in which deck. That goes for a file of the time before there were several decks too, which has the settings of the one deck at its top: they have to be put under `"decks"`, by the name the deck is to have. Digital Deck does not do that by itself. And it goes for a file of the time when the excluded pictures of a deck were kept in it, under `"excluded"`: they are kept in the picture folders now, and `node src/move-excluded.js` moves them there (see [Pictures that are excluded or deleted](#pictures-that-are-excluded-or-deleted)).

## A PIN in front of a deck

A deck can be given a PIN, on its Settings page, under *PIN*: 4 to 12 digits. The same place changes it and takes it away.

**What a PIN is in front of:** the deck's pictures, its Settings, the list of what its screens showed, and the deck itself: *Rename* and *Remove* on the page of the decks ask for the PIN of a deck that has one. The pages of the deck are open, as they hold nothing of it: they ask for the PIN.

**A deck with a PIN is locked or unlocked, and is so for everyone:** for every page of it, on every device. It is not a window that is unlocked, nor a browser: it is the deck.

- **Locked,** the deck answers nothing that is asked of it, its pictures included. Every page of it asks for the PIN, and shows nothing of the deck meanwhile: a screen that showed a picture shows none, within a second.
- **The right PIN unlocks it, wherever it is given,** at its last digit: the page knows how many digits there are, and Enter need not be pressed. So a screen that has no keyboard and no mouse is unlocked from another device: open the Settings of the deck on a phone, give the PIN there, and the screen goes on by itself within two seconds. (A page that asks for the PIN asks every two seconds whether the deck is still locked.) And a deck that is unlocked on its screen is unlocked on the phone.
- **It is locked again** by *Lock now* under *PIN* on its Settings page (behind how the deck stands, at the right), or by *Lock* on the page of the decks: that takes no PIN, as who can reach the deck may close it. By itself when the time is up that is set under *PIN* (*Locks by itself after*: `lockAfterSeconds`, a whole number of seconds up to 30 days, written in seconds, minutes or hours; none until it is set), counted from when the deck was unlocked. And whenever Digital Deck is started: what is unlocked is remembered for as long as Digital Deck runs, and no longer, so after an update or a power cut a deck with a PIN is locked until somebody gives the PIN.
- **A deck that is given its first PIN is unlocked,** until it is locked.
- **The PIN is changed and taken away only with the PIN the deck has** (*Current PIN*, under *PIN*): the deck is open to everyone while it is unlocked, and the lock is not theirs to change. A deck that is renamed is as open at its new name as it was.

**The pictures of a deck with a PIN are shown by that deck alone.** A PIN would be worth nothing if anyone could add a deck without one and give it the same folder. So:

- no other deck can be given a folder that has pictures of a deck with a PIN: not the folder itself, not one in it, not one around it that is meant with the folders in it (`/**`);
- a deck with a PIN cannot be given a folder with pictures that another deck shows;
- a deck cannot be given a PIN while another deck shows some of its pictures: take them out of the other one first.

Decks without a PIN may share folders as before.

**What stays open:** the decks that have no PIN, and the page of the decks: anyone who can reach Digital Deck can add a deck, and take away one that has no PIN.

**What a PIN is worth.** It keeps out who happens to open the deck's address. It is not a login:

- it is kept as it is in the settings file (`pin`, under the deck), and crosses the network as it is typed, unless Digital Deck is reached over HTTPS;
- a wrong PIN is answered after a second, and one after the other, so trying all the PINs of four digits takes hours and not a moment; nothing stops who has those hours;
- a deck that is locked says how many digits its PIN has, to whoever asks it: the page that asks for the PIN unlocks at the last digit, and Enter need not be pressed. Trying all the PINs is then no shorter than it is for the shortest PIN, of four digits, but it is no longer either: a longer PIN is worth less than it would be kept to itself;
- while a deck is unlocked, it is open to everyone who can reach Digital Deck: that is what has a screen without a keyboard unlocked from a phone. Lock it, or set a time after which it locks by itself, where that is too open.

**A PIN that is forgotten** is taken out of the settings file by hand (the line `"pin"` of the deck): who can write that file has the deck anyway.

```json
{
  "decks": {
    "personal": { "pictureDirs": ["~/Pictures/**"], "pin": "4711" },
    "work": { "pictureDirs": ["~/Work/Screens"] }
  }
}
```

(A settings file from before a deck was unlocked for everyone may hold a `"secret"` beside `"decks"`: the keys of the windows were made with it. It is not used any more, and can be taken out.)

## Two pictures side by side

A picture whose shape is not the screen's leaves some of the screen dark. A deck that is set to *Side-by-side* (under *Display*, behind *Show Border*) gives such a picture a second one there, where one fits. It takes a *Target Resolution*: the deck is played once, on the server, for all its screens, so it is the server that finds the second picture, and the screen it finds it for is the space of that resolution.

**Where the second picture is put.** A picture that is as wide as the screen (a photo that lies, on a screen that stands upright) has the second under it; one that is as high as the screen (a photo that stands, on a screen that lies) has it beside it. Both are as wide, or as high, as the screen, and each is as long the other way as its shape makes it.

**What comes of the two,** by how long they are together:

| The two together | What happens |
|---|---|
| no longer than the screen: they fit, and some of the screen is left dark | The deck may fill the screen, and what is left is within that maximum: both are stretched, by as much. Otherwise the deck may crop, and what is left is within that maximum: both are made larger, and lose as much of their sides. Otherwise both are whole, and what is left of the screen is dark in three parts of one size: before the first, between the two, and after the second. |
| longer than the screen | The deck may crop, and what is too much is within that maximum: both lose as much of their length. Otherwise they are no pair. |

A picture is never made smaller to make room for a second one. On a screen of 2160 x 3840, with photos of 4 by 3:

| Pair | Together | What comes of it |
|---|---|---|
| Two landscape 4:3 | 3240 of 3840 | fits, 15.6 % black left; stretched if Fill max ≥ 16 |
| Portrait 3:4 + landscape 4:3 | 4500 of 3840 | 14.7 % too long; paired only if Crop max ≥ 15 |
| Two portraits 3:4 | 5760 of 3840 | 33 % too long; no pair unless Crop max ≥ 34 |

- **A picture that fills the screen by itself stays by itself:** one that has the shape of the screen, and one that the deck may stretch or crop to the screen within its maximum. A second picture is for one that would leave the screen dark: a picture can be a second one only once in a round, and those are for the pictures that need one.
- **Which picture is the second:** one of those still to come in the round that is on. Shuffled, all of them are looked through, in the order they would come: the first that fits with nothing cut away for the two being too long; where none does, the first that fits with what the deck may crop. In their own order, only the picture that comes next is tried, as the order is what is wanted there.
- **The rounds are kept.** The second picture has had its turn in the round: it is counted, marked in the map, and does not come again until the round is over. So every picture still comes once in a round, by itself, as the first of two, or as the second; and a picture that alone fits beside the others is beside one of them, once. The last picture of a round has none still to come, and is by itself. A picture is not on screen in two steps running either: a new round opens with neither of the pictures that ended the last, and the second picture for the one that opens it is neither of them.
- **The two are one step.** They stay for the time of one picture; the controls go to the two before and to what comes after; under *On screen* both are listed, each with its own *Exclude* and *Delete*; the map outlines both. When one of the two leaves the deck, the other stays, by itself, for the time it still has. Each moves in its own place (the Ken Burns effect). One of the two that cannot be shown (its file is broken, it is not there any more) does not take the other with it: the page shows the other by itself, put as one picture is.
- **The sizes of the pictures are read from their files** (`src/picture-size.js`), when the deck is set to *Side-by-side*: a JPEG, a PNG, a GIF, a WebP, a HEIC and an AVIF say it near their start. A photo that a phone stored lying and says is turned is as it is shown: turned. They are read while the deck plays, one file after the other: a picture whose size is not known yet is shown by itself, so the first pictures after Digital Deck was started may be. A picture whose file does not say its size so (a RAW picture), or says it in a way that cannot be read, is always shown by itself. A file is read once for as long as it is the file it was (when it was changed last, and how large it is): one that another picture was put in the place of is read again when the folders are looked through next, within a minute. A file that cannot be read at the time (its disk does not answer) has no size for now, which is written to the log once, and is read again then as well.
- **How the two are put is the server's to say,** with what is on screen (`pair`, in the answer to `api/playing`: the second picture, whether it is under the first or beside it, how each is put in its place, and the shares of the screen that are theirs). The page of the deck makes the two places of it.


## What a deck has shown

For each deck, Digital Deck keeps what the deck has shown: how often each of its pictures came up, which were shown in the round that is on, in the order they were, and which of those were on screen together. It is what a deck goes on with when Digital Deck is started anew (the picture that was on screen, or the two that were, the round, the counts), and what the map under *Order* draws.

- **It is kept in a file of its own for each deck, beside the settings file,** called after that file and the deck: `deck.settings.playing.personal.json` beside `deck.settings.json` (with `npm start`, `data/deck.settings.<computer>.playing.personal.json`). It is not in the picture folders, where the excluded pictures are: it changes with every picture, and it is of a deck, not of a folder. A round runs through all the folders of a deck, and a picture that one deck has shown ten times another has not shown.
- **It is written a minute after it changed, at the latest, and when Digital Deck is told to stop.** A Digital Deck that is killed loses that minute at the most: a few pictures come again sooner than they would.
- **It is written whole,** as the settings file and the lists of the excluded pictures are: what is to be in the file is written beside it (`<the file>.writing`) and put in its place in one go. So the file is what it was or what it is to be, and never half of it or empty, whenever Digital Deck is ended while it writes. And Digital Deck that is told to stop goes on stopping when it is told again: Ctrl+C tells it twice where it was started with `npm start` (the terminal does, and npm passes it on), and a telling that nobody listens for would end it in the middle of writing.
- **It is not for writing by hand:** `{ "times": { "<the file of a picture>": 3 }, "round": ["<the file of a picture>"], "pairs": [["<the file of a picture>", "<the file of the one beside it>"]] }`. (A file from before there were two pictures side by side has no `pairs`: it names none.) On a file that cannot be that, Digital Deck does not start, and says which; with the file taken away, the deck starts anew.
- **A picture is counted when the order brings it,** not when it is gone back to. The second of two that are side by side is counted with the first, and has had its turn in the round. One that leaves the deck (excluded, deleted, its folder taken out of the deck) is counted anew when it comes back.
- **The file goes with a deck that is renamed, and is taken away with a deck that is removed.**
- **A browser keeps nothing of it.** (Before the decks were played on the server, each screen kept its round in its browser, as `digital-deck.round.<deck>`. That is not read any more.)

## Pictures that are excluded or deleted

A picture that should not come again is taken out from the Settings page, where the section *On screen*, under the picture folders, lists the pictures that were shown last: the latest first, each drawn small, with the file it is (on one line, a long one with … in its middle; selected and copied, it is the file in one piece). A press on the small picture shows the picture by itself in a new tab, with its file in full, as *Open* does for an excluded picture. Over the list are the controls of the pictures, for the screens (see [The page of a deck](#the-page-of-a-deck)): to hold the picture that shows, or to go back to one that went by, before it is excluded or deleted.

- **How the page knows.** The deck is played on the server, which so knows what is on screen; it remembers the pictures that were (the last 500 of them), for as long as Digital Deck runs, and lists the six latest that are still pictures of the deck. One that was deleted or excluded is not listed and does not count as one of the six: the picture that was on screen before them is listed in its place, where there is one, and when the next picture comes on screen, it is the one shown longest ago of the six that goes. A picture that is included again is listed where it was. The Settings page asks for the list every three seconds, and at once when a control is pressed there.
- **Why the last few and not only the one that shows:** by the time a button is reached for, the screen has often moved on.

| Button | Does | Undone by |
|---|---|---|
| **Exclude** | The picture is left out from now on. Its file is not touched. It is put on the list of the excluded pictures of its picture folder: the hidden file `.digital-deck-excluded` at the top of that folder, beside the folder of the deleted. The Settings page shows what is excluded under *Excluded pictures*: each by its file on one line (a long one with … in its middle) and, under it, smaller and in a lighter grey, the list that names it (both lists, where two do), with *Open*, which shows the picture by itself in a new tab of the browser, under the file it is in full. There may be many: the list says how many, has the one excluded last first, and is no higher than seven rows and a half, the rest being scrolled to. | *Include*, beside the picture in that list |
| **Delete** | After a question that shows the picture: its file is moved into the folder `.digital-deck-deleted` of its picture folder, under the path it had there, with the time behind its name (`Holiday/day 2/boat.png` becomes `Holiday/.digital-deck-deleted/day 2/boat - 2027-01-02 14.30.05.123.png`). Nothing is erased. | moving the file back by hand, and taking the time off its name |

- **The list of the excluded is kept in the picture folder**, not in the settings: a small file that names each picture by its path in the folder, in the order they were excluded in. It can be written by hand, and a list that names nothing more is taken away.
  ```json
  [
    "blurred.jpg",
    "day 2/boat.png"
  ]
  ```
- **What is excluded goes with the folder:** to another computer, to another place the folder is mounted at, into a copy of it. It is the same for every deck that shows the folder, and a folder that is taken out of a deck takes its list with it: set again, its pictures are excluded as they were.
- **A list counts for the folder it is in.** In a picture folder that is meant with the folders in it (`/**`), a list at the top of one of those folders counts too, for the pictures in that folder: it was written when that folder was a picture folder by itself. Lists are looked for in a picture folder and in the folders in it, not above it: a deck that is given a folder *inside* the one it had (`~/Pictures/2024` after `~/Pictures/**`) does not see the list of the folder above, and shows what was excluded there.
- **A list that cannot be one** (a file that was written by hand and holds something else) is a problem of its picture folder: the Settings page says so beside the folder, with the file, and the deck shows nothing until it is put right. Nothing is put on such a list or taken off it.
- **The order under *Excluded pictures*** is that of the lists: the pictures of one folder as they were excluded, the folder whose list was written last first.
- **The deleted folder is hidden** (its name starts with a dot), so what is in it is no picture of the folder: not shown, not counted, not to be had from the server. Empty it yourself when the pictures in it are really to go; Digital Deck never does. The list of the excluded is hidden too.
- **Nothing among the deleted is written over.** Each file has the time it came there behind its name, to the thousandth of a second, by the clock of the computer that Digital Deck runs on: pictures of the same name and path are beside each other there. (A container's clock says UTC, unless it is told a time zone, as `TZ`.)
- **Only a picture of the folders that are set can be excluded or deleted:** not another file, not what is hidden, not what a link leads to.
- **A screen that still shows the picture** goes on to the next within seconds: the one that came after it, or, shuffled, another.
- **An excluded picture whose file is gone** (moved, renamed) stays on the list of its folder, marked as no picture of the folders any more, until it is taken off the list there.
- **A folder that may only be read:** where the picture folder cannot be written to, Exclude, Delete and the buttons that rotate say so, and nothing is changed. That is how it is in Docker where the pictures are handed over to be read only (see [Digital Deck on a server](#digital-deck-on-a-server)), and how macOS may have it for the folders of the Photos library. The lists that are in such a folder still count.
- **Delete is not for the Photos library,** and neither is rotating. Photos keeps its own record of every file in `Photos Library.photoslibrary`. A file that is moved away behind its back is a picture that Photos still lists and can no longer open. Exclude is the way there: it adds its list to the folder and touches no picture. Delete such a picture in Photos.
- **A settings file that still names excluded pictures.** They were kept in the settings file once, under `"excluded"` of each deck, each as the file it is. Digital Deck does not start on such a file, as those pictures would be shown again, and says what to run: `node src/move-excluded.js` (with Docker: `./compose run --rm deck node src/move-excluded.js`). That puts each picture on the list of its picture folder and takes it out of the settings file, and says what it did. A file that is in none of the picture folders of its deck, or in a folder that cannot be written to, is left in the settings file and named: take it out of the file by hand.

## Rotating a picture

A picture that is shown by itself (a press on the small picture under *On screen*, on a square of the map, or on *Open*) has two buttons at the top right: a quarter to the left, and a quarter to the right. They turn the picture on that page only, until *Save* is pressed, which is beside them while there is something to save. That rotates the picture for good, in its own place, for every deck and every other program; the screens that show it show it so within a second. However often it was turned before, it is saved once: upside down is two presses and one *Save*. Who leaves the page without saving is asked by the browser whether to.

- **The file as it was is kept,** in the folder of the deleted, with the time behind its name, as a deleted picture is. That is so for each *Save*: a picture that is saved twice has two files there, the one it was at first and the one it was in between.
- **A JPEG loses nothing.** It can say which way it is turned, and only that is changed, by Digital Deck itself (`src/turn-jpeg.js`). A program that does not go by what a JPEG says of that shows it as it was.
- **A picture of another kind is written anew,** by a tool: `sips`, `magick` or `convert`, as for [HEIC and RAW](#heic-and-raw-pictures-a-browser-cannot-show); a PNG by ImageMagick where there is one, and by `sips` only where there is none. HEIC, WebP and AVIF are written at quality 90, and lose a little each time. A PNG loses nothing with ImageMagick; with `sips` neither, unless it is of 16 bits or partly transparent. Of an animated PNG only the first picture is left. A GIF loses nothing, but the colours of an animated one can change slightly. The Settings page says it behind the tool of each kind (*Lossless?*).
- **A picture that can have lost something says so in its name:** `boat.heic` is `boat-LOSSY.heic` once it was rotated, and stays that however often it is rotated. It is the same picture to every deck: it stays on screen, has come up as often as it had, and is excluded where it was. What is kept among the deleted has only the time behind its name: `boat - 2027-01-02 14.30.05.123.heic` is the original, and a file that says LOSSY there was in between. To have the original back, move it back by hand, take the time off its name, and delete the one that says LOSSY. (A PNG with transparency that `sips` rotated always says so: whether it is partly transparent anywhere is not looked for.)
- **RAW cannot be rotated:** no tool writes it.
- **A picture that cannot be rotated stays as it is,** and the page says why.

| Digital Deck runs | JPEG | PNG | HEIC | GIF, WebP | AVIF |
|---|---|---|---|---|---|
| on a Mac | nothing | nothing: `sips` | nothing: `sips` | `brew install imagemagick` | `brew install imagemagick` |
| on Linux | nothing | `sudo apt install imagemagick` | that, and `libheif-plugin-libde265 libheif-plugin-x265` | `sudo apt install imagemagick` | that, and `libheif-plugin-aomdec libheif-plugin-aomenc` |
| in Docker | nothing | nothing: ImageMagick is in the image | nothing | nothing | nothing |

The Settings page says under *Supported file types* what rotates each kind on this computer, or what it takes. Each tool is tried for that with a small picture of the kind, and what it wrote is looked at: what a tool lists is not taken for it.

## HEIC and RAW: pictures a browser cannot show

A browser shows neither HEIC pictures (a phone's) nor RAW pictures (a camera's: `.dng`, `.cr2`, `.cr3`, `.nef`, `.arw`, `.raf`, `.orf`, `.rw2` and more; the list is `KINDS` in `src/converters.js`). Digital Deck shows a JPEG copy of them, which a tool of the computer makes. Without such a tool the pictures of that kind are passed over, as other files are.

**What has to be installed**

| Digital Deck runs | HEIC | RAW |
|---|---|---|
| on a Mac (`npm start`) | nothing: `sips` is part of macOS | nothing: `sips` |
| on Linux (`npm start`) | `sudo apt install imagemagick libheif-plugin-libde265` | `sudo apt install imagemagick` |
| on a server, in Docker | nothing: ImageMagick is in the image | nothing |

- **On Linux it depends on the release**, as tried in December 2026:
  - *Ubuntu 24.04:* ImageMagick converts RAW. For HEIC it needs the decoder, which is a package of its own and does not come along: `libheif-plugin-libde265`. Without it ImageMagick lists HEIC as readable and fails on every picture.
  - *Ubuntu 22.04:* ImageMagick converts HEIC (there is no package for the decoder, and no need of one), and does not convert RAW: it is built without LibRaw, though it lists the formats.
  - *Debian 13:* `sudo apt install imagemagick` converts both.
- **Homebrew is not needed on a Mac.** An ImageMagick from `brew install imagemagick` is found too, but only after `sips`; and LibRaw is not among what Homebrew builds it with, so it would not convert RAW.
- **In Docker, what is installed on the server does not count:** a container sees none of the server's programs. The image has ImageMagick with its parts for HEIC and RAW (`docker/deck.Dockerfile`).

**How the tools are found.** Digital Deck looks for `sips`, then `magick` (ImageMagick 7), then `convert` (ImageMagick 6) among the programs of the computer (the `PATH`), and takes for each kind the first that is seen to convert it:

- *HEIC:* the tool converts a small HEIC picture that Digital Deck has with it (`src/heic-sample.heic`). What a tool lists as readable is not taken for it, for the reason above.
- *RAW:* the tool says so itself: `sips` lists the kinds it reads; ImageMagick says that it was built with LibRaw, and lists the formats.

The Settings page shows, under *Supported file types*, which tool converts each kind, or what the kind takes on this computer. The tools are looked for again every minute, so one that is installed while Digital Deck runs is found without starting it anew.

**How a picture is converted**

- **When it is first asked for**, by a page that is about to show it. The picture before it stays on the screen meanwhile: about a second for a RAW picture on a fast computer, longer on a small one, and much less for HEIC.
- **One picture at a time**, also when several screens ask at once: converting a RAW picture takes a good deal of memory for as long as it lasts.
- **The copy is the picture whole**, at JPEG quality 90, turned the way it was taken.
- **Into a temporary folder of Digital Deck's own** (`deck-…` in the computer's temporary folder, or in the one that `TMPDIR` names), which is made when Digital Deck starts and taken away when it stops. Nothing is written beside the pictures.
- **At most 256 MB of copies are kept;** beyond that the ones longest unused go, and are made again when their picture comes round. A picture that has changed gets a new copy.
- **A picture that cannot be converted** (a camera too new for the tool, a file that is damaged) is passed over by the page, and Digital Deck's log says which and why.

## Who can reach it

- `npm start` answers on this computer only (`127.0.0.1`). `DECK_HOST` names another address to listen on (`0.0.0.0` for all of them), `PORT` another port. `DECK_BROWSE_FROM` names the folder that *Browse…* on a Settings page starts in, where that is not to be the home folder. `DECK_MAPPED_PREFIX` names a folder that all the pictures are under, as they are in a container (see [Digital Deck on a server](#digital-deck-on-a-server)): the paths of picture folders are then written, said and kept without it, and nothing outside it is to be seen.
- **Digital Deck has no login.** Whoever can reach its address can add a deck and set which folders it shows: any folder that the user Digital Deck runs as can read, except the folders of a deck with a PIN. Of those folders it gives out pictures only, never other files. *Browse…* on a Settings page tells the names of the folders that this user can look into, anywhere on the computer, and how many pictures each has: no file, and no name of one. Whoever can reach a deck can also press its controls, for all its screens, and exclude pictures in it, which writes the list of the excluded in their folder, delete them, which moves them into the hidden folder and erases nothing, and rotate them. A deck with a PIN is reached only with that PIN, which is no more than it is said to be above. Put Digital Deck on a network at home and nowhere else.

## Digital Deck on a server

Digital Deck can run on a server at home (with Docker) and be opened from any screen in a browser. The code is in the image. Outside it are the pictures and one folder for the settings file:

```
/home/you/Pictures/                the pictures; in the container, /mapped-dirs/home/you/Pictures
/home/you/.config/digital-deck/    the settings folder; in the container it is /data
  deck.settings.json               the server's settings, written from the Settings page
  deck.settings.playing.<deck>.json   what a deck has shown: one for each deck, written by Digital Deck
```

All that Docker needs is in the folder `docker/`: `deck.Dockerfile` (Node, pinned by digest, the code, and ImageMagick for the pictures that have to be converted, from Alpine's own packages), `deck.Dockerfile.dockerignore` (what of the repository is sent to Docker: the code, never the data), `compose.yaml`, `compose` (the script Digital Deck is started with: `docker compose`, after seeing to what Docker cannot), `.env.example`, and the empty folder `no-pictures` (what a picture folder that is not named in `.env` is in the container).

On the server:

```
git clone <this repository> digital-deck
cd digital-deck/docker
cp .env.example .env             # then name the pictures in it, see below (ls -la shows the file: its name starts with a dot)
./compose up -d --build          # sudo ./compose up -d --build, where docker needs sudo
./compose logs deck              # "Digital Deck: http://0.0.0.0:3300"
```

`./compose` is `docker compose`, with the same words after it, once it has seen to two things that Docker cannot see to itself:

- **The user Digital Deck runs as** is the one who calls it. Through `sudo` that is the one who called `sudo`, not root: `sudo` is for Docker, not for Digital Deck. (Docker itself sees only root then.) It is root only when it is root who calls, which is for pictures that are root's.
- **The folder for the settings** is that user's: `digital-deck` in their configuration folder, `~/.config/digital-deck` (in `$XDG_CONFIG_HOME`, where that is set). When it is not there, `./compose` makes it, as that user. (Docker would make it as root, and every folder on the way to it: Digital Deck could not write in it.)

One user says it all, then: Digital Deck reads the pictures as that user, writes in their folders as that user (the list of the excluded, the folder of the deleted), and its settings are theirs. `.env` names another user, or another folder, where it is to be another.

What goes into `.env`:

```
DECK_MAPPED_DIRECTORY_0=/home/you/Pictures
DECK_MAPPED_DIRECTORY_1=/mnt/disk2/Scans
```

Only the folder numbered 0 has to be named. What else `.env` can say:

```
DECK_UID=1002
DECK_GID=1002
DECK_DIR=/home/you/.config/digital-deck
DECK_PORT=3300
```

- `DECK_MAPPED_DIRECTORY_0` to `DECK_MAPPED_DIRECTORY_3` are the folders the pictures are in: up to four folders of the server, wherever they are, each named by its full path. The one numbered 0 has to be named; the others that are not needed are left out. `./compose` does not go on with a `.env` that names a folder with another number (`DECK_MAPPED_DIRECTORY_4`), which would not be handed to the container, that names one otherwise than by its full path, or as the folders were called before (`DECK_PICTURES`, which is `DECK_MAPPED_DIRECTORY_0` now, and `DECK_PICTURES_1` to `_3`, which have kept their numbers). It says what to write.
- `DECK_MAPPED_PREFIX` is the folder of the container that those folders are handed over under: `/mapped-dirs` when left out, and there is seldom a reason to name another. Each folder is there by the path it has on the server: `/home/you/Pictures` is `/mapped-dirs/home/you/Pictures` in the container. Digital Deck is told the folder, and leaves it out of all that it says and keeps (see below).
- `DECK_UID` and `DECK_GID` are the numbers of the user Digital Deck runs as, where that is not to be the one who calls `./compose`: the user whose pictures they are, who has to be able to read them, and to write in their folders for Exclude and Delete to work. `id -u them` and `id -g them` show the numbers, and `ls -ln` shows those of the pictures in the third and fourth column; 0 and 0 are root. Pictures of several users are shown where this one user can read them all.
- `DECK_DIR` is the folder for the settings file, where it is not to be `digital-deck` in the configuration folder of that user. It is needed where the server has no home folder for the user that `DECK_UID` names: `./compose` says so. A folder that is named and is not there is made as well, as that user.
- `DECK_PORT` is the port Digital Deck is reached at on the server. It can be left out when that is 3300. For another one, write it here (`DECK_PORT=8080`) and run `./compose up -d` again: Digital Deck is then at `http://<the server>:8080/`. In the container Digital Deck listens on 3300 whatever is written here (`PORT=3300` in `deck.Dockerfile`, which is not for changing): `compose.yaml` publishes that port of the container as `DECK_PORT` of the server (`"${DECK_PORT:-3300}:3300"`).

Then Digital Deck is at `http://<the server>:3300/` from the network at home: the page of the decks. Add a deck there, `personal` say; it is at `http://<the server>:3300/personal/`, and its settings at `http://<the server>:3300/personal/settings`.

- **A picture folder is written under Settings by the path it has on the server:** `/home/you/Pictures/**` for all of that folder, or one line for each folder in it that is wanted (`/home/you/Pictures/Holiday` for the pictures in that folder, `/home/you/Pictures/Family 2026/**` for those in the folders in it as well). *Browse…* on the Settings page starts in the folder numbered 0 (`/home/you/Pictures`), and shows what is handed over and nothing else: *Up* leads through the folders that folder is in, each with the one folder in it, to the top, `/`, and no higher. Of the container itself there is nothing to be seen, and nothing of it can be set as a picture folder.
- **What is set of a deck does not depend on `.env`.** A deck keeps its picture folders by their paths on the server, and so do the lists of the excluded and what a deck has shown: nowhere is a name that only the container has. So a folder can be handed over as another of the four, or the folder around it can be handed over in its place (`/home/you` for `/home/you/Pictures`), and every deck finds its pictures as before. And a `.env` that was lost is written again from what the decks say: a deck whose folder is not handed over says "The folder /home/you/Pictures/Holiday does not exist", which is the folder to name. (The container sees the folders under `/mapped-dirs`; Digital Deck puts that in front only where it touches the disk: `src/disk.js`.)
- **Exclude, Delete and rotating write in the picture folders.** Exclude keeps the list of the excluded at the top of the picture folder, Delete moves the file into a hidden folder there, and rotating does that and writes the picture anew. So the container is handed the pictures to write to, and the user Digital Deck runs as has to be able to write in those folders. To hand the pictures over to be read only, say so in `compose.override.yaml` (the same file as below; this line takes the place of the one in `compose.yaml`), and run `./compose up -d` again. All three then answer that it could not be done; the lists that are in the folders still count.
  ```yaml
  services:
    deck:
      volumes:
        - "${DECK_MAPPED_DIRECTORY_0}:/mapped-dirs${DECK_MAPPED_DIRECTORY_0}:ro"
  ```
- **Picture folders elsewhere on the server.** The container sees only what is handed to it. A folder that is not in `DECK_MAPPED_DIRECTORY_0` is named in `.env` as `DECK_MAPPED_DIRECTORY_1`, `DECK_MAPPED_DIRECTORY_2` or `DECK_MAPPED_DIRECTORY_3`: run `./compose up -d` again, and add it under Settings by its path on the server (`/mnt/disk2/Scans/**`). In *Browse…*, which starts in the folder numbered 0, it is found from the top: *Up* until `/`, and down from there. For more than four, write a file `compose.override.yaml` beside `compose.yaml` (Docker reads it by itself; it is not in git), with the folder under `/mapped-dirs` by its own path, and run `./compose up -d` again:
  ```yaml
  services:
    deck:
      volumes:
        - "/mnt/disk3/Slides:/mapped-dirs/mnt/disk3/Slides"
  ```
- **The address stays.** It is the server's name and the port. The port is `DECK_PORT` in `.env` (3300 when left out); a restart, a rebuilt container or a new version does not change it.
- **Who can reach it.** Digital Deck has no login, and a PIN is only in front of the deck it is set on (see above). `compose.yaml` publishes the port on all of the server's addresses, which is right for a network at home and nowhere else. With Tailscale on the server, publish it on the Tailscale address only: write that address in front of the port in `compose.yaml`, `"100.x.y.z:${DECK_PORT:-3300}:3300"` (see the comment there).
- **The user it runs as.** The container runs as the user that `./compose` tells Docker, and reads and writes as that user does on the server. Docker makes no user of its own for this.
- **`docker compose` by itself.** It is `./compose` that tells Docker the settings folder and the user. `docker compose` without it stops with "Start Digital Deck with ./compose …", also for `logs` and `down`: so that Digital Deck is not started with another folder than the one it has its settings in. Where `.env` names `DECK_DIR`, `docker compose` goes on as it did: as the user 1000 unless `.env` names `DECK_UID` and `DECK_GID`, and with a folder that has to be there and be that user's. (Docker makes a folder that is not there as root, and Digital Deck stops with "Digital Deck did not start. /data cannot be written to …" in the log, until the folder is that user's.)
- **`sudo`, or the docker group.** Docker's commands need root: without `sudo` they end with "permission denied while trying to connect to the docker API". So it is `sudo ./compose …` there, which does not make Digital Deck run as root: it runs as the one who called `sudo`. `sudo usermod -aG docker <you>` (and logging in again) does away with the `sudo`, but whoever is in that group has root on the server in all but name.
- **Converted pictures are kept in memory.** The container can write nowhere but in the picture folders, in the settings folder and in its temporary folder, which is in memory: the JPEG copies of HEIC and RAW pictures are there, at most 256 MB of them, and gone when the container stops.
- **A new version.** On the server: `git pull`, then `./compose up -d --build` again. The screens that show the deck load it anew by themselves within seconds.

## The code

```
src/main.js            starts Digital Deck: checks the settings file, then listens
src/config.js          what the environment says: the settings file, the address, the port
src/server.js          the page of the decks (/, /api/decks) and, at its name, the pages of each deck and what they ask for (/personal/api/playing, …/controls, …/map, …/deck, …/folders, …/picture, …/settings, …/showing, …/excluded, …/deleted, …/rotated)
src/decks.js           the decks there are, each kept under its name in the settings file; the PIN of a deck, whether the deck is locked, and whose pictures are whose
src/pins.js            what a PIN is, and the wait before a wrong one is answered
src/playing.js         a deck being played, for all its screens: the picture that is on screen (or the two that are side by side), what was on screen before, how often each came up, and what the controls say
src/sequence.js        the order the pictures come in: round after round, each picture once in a round
src/pairing.js         two pictures side by side: whether two are a pair, how they are put, and which picture is the second
src/picture-size.js    the size of a picture, read from its file
src/sizes.js           the sizes of the pictures as far as they are known, read while the deck plays
src/listing.js         what a deck has to play, looked up once a minute and when the deck was changed
src/shown.js           the pictures that were on screen last, for the Settings page
src/changes.js         how often a deck was changed: what there is to play is looked up anew then
src/deck-settings.js   the settings of a deck: what each may hold, which of them a page that shows the deck is told, the folders as they are on this computer, the deck made of them, and excluding, deleting and rotating a picture
src/excluded.js        the list of the excluded pictures that a picture folder keeps at its top
src/move-excluded.js   run by hand, once: moves the excluded pictures that a settings file still names to the lists of their picture folders
src/pictures.js        which files of a folder are pictures, and the file of one of them
src/disk.js            the disk as the pictures are seen on it: in a container, the folders of the server under one folder, by the paths they have on the server
src/folders.js         the folders in a folder, for a picture folder to be chosen by going to it
src/converters.js      the tools that convert HEIC and RAW pictures: which there are, and the JPEG copies they make; and the same tools rotating a picture
src/turn-jpeg.js       rotates a JPEG, by what it says of which way it is turned
src/can-lose.js        whether a PNG or a GIF can lose something when a tool rotates it
src/exif.js            which way a picture is turned, in what the camera wrote of it
src/http.js            the HTTP plumbing, and the pages of the app, held as they were when it started; with paths.js, settings-file.js and validation.js
public/decks.html      the page of the decks, at / (decks.js)
public/missing.html    the page for an address at which there is nothing (missing.js)
public/index.html      the page of a deck (deck.js, which follows the deck as the server plays it; how a picture moves is motion.js, the space the pictures are put in, and the places of one picture or two in it, is stage.js, and how a picture is put in it, whole or stretched or cropped, is fit.js)
public/controls.js     the controls of the pictures (the one before, pause, the next), for the page of a deck and for its Settings
public/view.html       one picture by itself, with the file it is and the buttons that rotate it (view.js): what Open on the Settings page shows
public/settings.html   the Settings of a deck (settings.js; a time written in seconds, minutes or hours is duration.js, choosing a folder by going to it is browse.js, the deck as a map is round.js)
docker/                Digital Deck on a server
tools/check-pages.mjs  looks at the pages in a headless Chrome
tools/dev.mjs          runs Digital Deck for working on it: started anew when a file of it changes (npm run dev)
```
