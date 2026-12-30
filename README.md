# Kids video library

A video library for a family's Mac, iPad and iPhone, unlocked by a parent's
Face ID or Touch ID: an installable web app (PWA). Videos are prepared once on
the Mac into `.shelfvideo` files (with shelfvideo; `.kidsvideo` files prepared
before the rename work too). Pausing is free; playing needs Face ID every
time; nothing plays by itself, except the next video of a playlist a parent
started.

**Two words used throughout:**
- **The shelf:** where the prepared videos live, normally a "Kids Library"
  folder in Google Drive. It holds everything.
- **The catalogue:** what one device shows the child. A parent adds videos to
  it, behind Face ID. Each device has its own.

Each video in a catalogue is either:
- **streamed:** added from Google Drive. The device keeps only its title and
  poster; it plays from the shelf and needs the internet.
- **stored:** added with "Add video" (from Files, e.g. after AirDrop). A copy
  is kept on the device; it plays offline and uses the device's space.

- **Live app:** https://kids.rohailtaimour.com/
- **What it does:** the behaviour specs in `e2e/features/` are the source of truth.
- **Working on it:** `AGENTS.md`. **Preparing videos:** `tools/README.md`.
- **How it is built, and the one-time Google Drive setup:** [`docs/`](docs/README.md).

## Using it

- **Install.** Mac: Chrome → ⋮ → Cast, save and share → Install page as app
  (or Safari → Add to Dock). iPad and iPhone: Safari or Chrome → Share → Add to
  Home Screen. On iPad and iPhone every browser uses Apple's WebKit, so the
  choice of browser changes nothing.
- **Each device has its own catalogue**, kept in that device's browser storage,
  and is unlocked with that device's Face ID or Touch ID (see Unlocking below).
- **Streaming from Google Drive:** "Add from Google Drive" (behind Face ID) signs
  in to Google and lists every `.shelfvideo` on the shelf and in its
  subfolders, the new ones ticked and the ones already there greyed out;
  untick what you don't want and tap Add, so adding again later adds only new
  episodes. The first time on a device it asks which folder is the shelf
  (from the account's My Drive and "Shared with me"; with one folder only, it
  doesn't ask); Settings shows it, and "Change shelf" picks another. They're added as streamed: only their title and
  poster are read. The app only reads Google Drive (read-only permission), and
  the device account sees nothing but the shelf. The button appears once the site is
  deployed with a Google project's values: see
  [Setting up Google Drive](docs/google-drive-setup.md).
- **Organising the shelf** is done in Google Drive (or Finder), not in the app.
  A streamed video's title is its file name, and each folder directly in the
  shelf is a series (`Kids Library/Wobble Town/…` → "Wobble Town", subfolders
  included); a video directly in the shelf is a video of its own. Rename or move a file
  and every device follows at its next Google sign-in. `SxxEyy` in a name
  orders a series' episodes. Share the whole shelf folder with the device
  account: what is inside it is shared too.
- **Playing a streamed video** needs the internet and a Google sign-in. Google
  gives a web app like this one (no server of its own) a sign-in that lasts
  about an hour, and renewing it needs a tap. So it is renewed on the tap that
  opens a streamed video, kept while the app stays open until it runs out, and
  a video pauses just before it runs out (play to go on: Face ID, then
  Continue). Closing the app, or "Sign out of Google" in settings, ends it.
  Once the
  device account has approved the app, renewing asks nothing: Google's window
  opens and closes by itself.
- **Storing a video on the iPad or iPhone** (to watch offline): AirDrop its
  `.shelfvideo` from the Mac (it lands in Files → Downloads), or download it from
  Google Drive into Files. In the app: Add video → Face ID → Continue → pick it there. Then
  delete it from Downloads: the app keeps its own copy, so leaving it there
  stores the video twice.
- **Downloading a streamed video** (for a trip, or a bad connection): hold a
  video to start selecting, tick more, then **Download** (behind Face ID). A
  downloaded video plays and seeks with no internet, like a stored one; its
  tile says **Downloaded**, a series tile says how many of its episodes are,
  and the **Downloaded** toggle next to search shows only what plays offline.
  With no connection, streamed videos that aren't downloaded are dimmed. A download is meant to be
  short-lived: Settings → Downloads → **Remove download** frees the space, and if the
  browser clears it, the video simply streams again.
- **Playing several in a row** (a playlist): hold a video in the library or a
  series to start selecting, tap more to tick them, then Play. They play in
  the order ticked; Face ID is asked once, at the start, and each next video
  starts by itself. Pausing is free and going on needs Face ID; back ends the
  playlist. A tap on a video still plays it alone. If Play needs a Google
  sign-in first, the videos stay ticked until it is done, also if it is closed.
  Playlists aren't saved yet.
- **Removing** (behind Face ID): hold a video to start selecting, tick more,
  then **Remove**. A stored video's copy is deleted and frees the space. A
  streamed video is only taken off this device (with its download, if any); it
  stays on the shelf and can be added again. A streamed video deleted from Google Drive
  (or in its trash) leaves the library by itself at the next Google sign-in,
  or when it is opened; a downloaded one stays.
- **"Time is up"** (with the watch-time limit): when the time runs out, a
  little built-in tune plays. In Settings (behind Face ID) a parent can choose a
  picture or GIF to show with "Time is up", and a sound file to play instead of
  the tune. Both stay on that device only, like stored videos.
- **Deleting the home-screen app** (or clearing its data) empties its
  catalogue and deletes its stored copies. The shelf is the backup: add the
  videos again from it.
- **Keep a child inside the app:** turn on iPad Guided Access.
- **Honest limits.** Face ID and the watch-time limit stop a child, not a
  determined adult: someone who knows the device passcode, or can change the
  browser's storage, gets past them, and clearing the browser data resets
  everything.

## Unlocking

Everything a parent does (play and going on after a pause, Settings, search,
adding, downloading) is unlocked with the device's **Face ID or Touch ID**.
There is no PIN of the app's own.

- **The rules for parents:** your child must not know the device's passcode,
  and must not have their face (or finger) enrolled on the device. When Face ID
  fails, the device offers its passcode instead, so the passcode unlocks the
  app too.
- **Both parents enrol on the device.** The app stores no face: the device
  accepts any face (or finger) enrolled on it. An iPad with Face ID holds two
  faces, so add the second parent as its **Alternate Appearance** (Settings →
  Face ID & Passcode); on a Mac, each parent adds a Touch ID finger. First run
  says so too.
- **First run** sets up Face ID: the device saves a passkey for this app
  ("Continue", then Face ID). It can't be skipped. A device without Face ID,
  Touch ID or a passcode can't use the app, and says so.
- **Every unlock:** tap, and the device's own Face ID sheet shows. Adding a
  video, adding from Google Drive when a Google sign-in is due, downloading
  then, and playing a streamed video after its sign-in ran out need one more
  tap, on **Continue**: the browser only opens a file picker or Google's window
  during a tap, and Face ID takes a moment.
- **When Face ID fails or is cancelled**, the app shows "Use Face ID" to try
  again, and Cancel. Play from Control Center or the lock screen also waits for
  a tap on "Use Face ID". Tapping again while Face ID is asked does nothing.
- **Failed tries are the device's business.** After several, it asks for the
  passcode; wrong passcodes can lock the whole device for a while, as on its
  lock screen. The app itself never locks.
- **If the passkey is gone** (deleted in Passwords, or the browser's data
  cleared), Face ID fails every time: after a second failure in the same
  prompt, "Set up Face ID again" shows. It needs Face ID or the passcode, and
  replaces the app's passkey rather than adding another. Deleting the
  home-screen app also empties its catalogue.
- **Installs from before** set up Face ID again on their next start. Their
  PIN is forgotten, and the device is asked to remove the passkey they made;
  older iPads and browsers can't, so delete any other "Kids videos" passkeys in
  Passwords. Those no longer unlock the app.
