# Diary

A private diary that looks and turns like a real notebook: ruled cream paper, a red margin, punched holes, taped-in photos, and a cover that stays shut until you unlock it.

- **Locks:** pattern, 6-digit PIN or password, plus fingerprint or face where the device supports it, and a recovery code.
- **Writing:** autocorrect with undo, "did you mean", checklists, headings, photos, a mood for each day, #tags, search, a calendar and "on this day".
- **Voice notes:** record on any page, name them, play them back. Older recordings from the phone can be brought in, each on its own date.
- **Looks:** six covers, day and night, lined, dotted or plain paper, three kinds of lettering.
- **Light:** plain HTML, CSS and JavaScript. No accounts, no trackers, no libraries, no build step. Works offline.

## Run it

```sh
npm start        # http://localhost:8080
npm test
```

## The Android app

`android/` wraps the same files in a small app (Android 10 or newer). It has no internet permission, so nothing can leave the phone through it. Pages, photos and voice notes are kept in the app's own database, because Android may clear a web view's storage when the phone is nearly full.

```sh
cd android
export DIARY_KEYSTORE=/path/to/diary.jks DIARY_KEYSTORE_PASSWORD=...
gradle assembleRelease   # app/build/outputs/apk/release/app-release.apk
```

The signing key is not in this repository and must never be. Updates install over the old app only when they are signed with the same key, so keep the key file and its password safe. Raise `versionCode` in `android/app/build.gradle` for each update.

**When the app is deleted,** Android offers to keep its data. With that ticked, installing the app again brings the diary back. Settings, next page, also has **Keep a copy in Downloads**: one encrypted file, refreshed whenever you leave the diary, that stays on the phone whatever happens to the app. After either one, turn fingerprint on again; the phone drops that key with the app.

## In a browser

Put this folder on any HTTPS host (GitHub Pages works as is), open it and choose **Add to Home screen**. Fingerprint and offline use need HTTPS.

## How it keeps your pages private

Pages, photos and voice notes are encrypted with AES-256-GCM before they are stored. The key is random and is itself stored only in locked form, once for each way in: your pattern, PIN or password (PBKDF2, 600,000 rounds), your recovery code, and your fingerprint (in the app, a key in the phone's secure hardware, which works only after the sensor says yes, or, where Android rates the sensor too weak for that, only once the app has seen it say yes; in a browser, a passkey with the PRF extension). The page's security policy blocks it from contacting any other site.

Worth knowing:

- **Everything lives in one app or browser on one device.** Clearing its data deletes the diary, so save a backup now and then (Settings, next page).
- **Lost lock and lost recovery code means lost diary.** Nobody can reset it.
- **A long password is the strongest lock.** The wait after wrong tries stops someone holding your phone. It does not stop someone who has copied the stored files and can guess all PINs or patterns on their own computer.
- Autocorrect is for English. It steps back when the words around it look like another language.

## Changing the code

| Where | What |
| --- | --- |
| `js/vault.js` | keys, locks, encryption |
| `js/words.js`, `js/typos.js` | autocorrect |
| `js/book.js` | cover and page turning |
| `js/editor.js` | writing on the page |
| `js/voice.js`, `js/oldvoices.js` | recording, playing, bringing in older recordings |
| `js/native.js`, `android/` | what the Android app adds |
| `js/pages.js`, `js/cover.js` | what each page and the cover show |
| `css/diary.css` | all looks; colours are at the top |

After changing any file the app loads, run `npm run stamp` so installed copies pick up the new version.

Fonts and the word list come with their own licences: `fonts/LICENSE.txt`, `data/LICENSE.txt`.
