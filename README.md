# Diary

A private diary that looks and turns like a real notebook: ruled cream paper, a red margin, punched holes, taped-in photos, and a cover that stays shut until you unlock it.

- **Locks:** pattern, 6-digit PIN or password, plus fingerprint or face where the device supports it, and a recovery code.
- **Writing:** autocorrect with undo, "did you mean", checklists, headings, photos, a mood for each day, #tags, search, a calendar and "on this day".
- **Looks:** six covers, day and night, lined, dotted or plain paper, three kinds of lettering.
- **Light:** plain HTML, CSS and JavaScript. No accounts, no trackers, no libraries, no build step. Works offline.

## Run it

```sh
npm start        # http://localhost:8080
npm test
```

To use it on a phone, put this folder on any HTTPS host (GitHub Pages works as is), open it in the browser and choose **Add to Home screen**. Fingerprint and offline use need HTTPS.

## How it keeps your pages private

Pages and photos are encrypted with AES-256-GCM before they are stored. The key is random and is itself stored only in locked form, once for each way in: your pattern, PIN or password (PBKDF2, 600,000 rounds), your recovery code, and your fingerprint (a passkey with the PRF extension). The page's security policy blocks it from contacting any other site.

Worth knowing:

- **Everything lives in one browser on one device.** Clearing that browser's data deletes the diary, so save a backup now and then (Settings, next page).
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
| `js/pages.js`, `js/cover.js` | what each page and the cover show |
| `css/diary.css` | all looks; colours are at the top |

After changing any file the app loads, run `npm run stamp` so installed copies pick up the new version.

Fonts and the word list come with their own licences: `fonts/LICENSE.txt`, `data/LICENSE.txt`.
