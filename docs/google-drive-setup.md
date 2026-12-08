# Setting up Google Drive

A one-time setup per installation of the app (the site and its GitHub repo),
about 20 minutes, in a browser on the Mac. It lets the devices add and stream
videos from the **shelf**: the Google Drive folder (normally "Kids Library")
that holds the prepared `.shelfvideo` files (prepared with shelfvideo:
https://github.com/roumail/shelfvideo, whose `docs/shelf-setup.md` is the same
setup for any app). Until it's
done, "Add from Google Drive" stays hidden and everything else works.

The devices sign in with a **device account**: a separate, regular (adult, not
Family Link) Google account with Viewer access to the shelf (the library
folder) and nothing else. The Google project lives on that account too.

1. **Create the device account** in a separate browser profile (accounts.google.com
   → Create account → For my personal use, adult birth date) and turn on its
   2-Step Verification. Stay signed in only as this account for the next
   steps: Google's console uses whichever account is active.
2. **Share the shelf** (the library folder) from the account that owns it: Share → add the
   device account as Viewer. No folder settings need changing.
3. **Check access** as the device account: drive.google.com → Shared with me
   shows the folder and offers Download on its files. Optionally: right-click the
   folder → Organize → Add shortcut to My Drive.
4. **Google Cloud project:** console.cloud.google.com → New project (no
   organization, no billing). APIs & Services → Library → enable **Google Drive
   API**.
5. **Consent screen:** APIs & Services → OAuth consent screen → Get started.
   App name and support email (the device account); Audience: External. Under
   Branding: home page = the app's address, authorized domain = its domain.
   Data access → Add or remove scopes: add `https://www.googleapis.com/auth/drive.readonly`
   (a restricted scope; if it isn't in the list, paste it under "Manually add
   scopes"), then Update and Save. Audience → Test users: add the device
   account, and leave the app in Testing: test users need no Google review.
6. **Credentials** (APIs & Services → Credentials → Create credentials →
   **OAuth client ID**): Web application. Authorized JavaScript origins: the
   site's origin only, for example `https://www.example.com` (no path, no
   trailing slash). No redirect URIs. The app doesn't use the client secret,
   and needs no API key.
7. **Put the client ID in GitHub** (repo → Settings → Secrets and variables →
   Actions), then redeploy the latest release (Actions → Deploy → Run workflow
   with its tag) so the site serves it:

   | Name | Where | Where to find it | Looks like |
   |---|---|---|---|
   | `GOOGLE_CLIENT_ID` | Variables | Credentials → OAuth 2.0 Client IDs → your client | `123456789012-abc123….apps.googleusercontent.com` |

   The client ID is public by design.
8. **On the iPad and iPhone:** open the app online, close it in the app
   switcher and open it again; "Add from Google Drive" shows next to "Add
   video". Add from Google Drive → Face ID → Continue → sign in as the device account. The
   first time, Google says it "hasn't verified this app" (it stays in Testing):
   Continue, then allow "See and download all your Google Drive files". Then
   the first time it asks which folder is the shelf: tap the library folder,
   and its videos are listed to add. If
   the sign-in window doesn't open after Continue, check Settings → Safari → Block Pop-ups, or
   try from the site in a Safari tab.

**Later.** The device account's myaccount.google.com → Security → Your
connections to third-party apps lists the app with read-only access to Google
Drive; access can be removed there.
