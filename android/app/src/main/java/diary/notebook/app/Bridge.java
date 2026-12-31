package diary.notebook.app;

import android.content.ContentUris;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** What the page may ask of the phone. js/native.js is the other end. */
class Bridge {
    private static final String FOLDER = Environment.DIRECTORY_DOWNLOADS + "/Diary/";
    private static final Uri DOWNLOADS = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);

    private final DiaryActivity app;
    private final Voices voices;
    private final Finger finger;
    private final Shelf shelf;
    private Uri file;
    private OutputStream out;

    Bridge(DiaryActivity app, Voices voices, Shelf shelf) {
        this.shelf = shelf;
        this.app = app;
        this.voices = voices;
        this.finger = new Finger(app);
    }

    @JavascriptInterface public String fingerState() { return finger.state(); }
    @JavascriptInterface public void fingerSetUp(int id) { app.runOnUiThread(() -> finger.setUp(id)); }
    @JavascriptInterface public void fingerSeal(int id, String secret) { app.runOnUiThread(() -> finger.seal(id, secret)); }
    @JavascriptInterface public void fingerOpen(int id, String sealed) { app.runOnUiThread(() -> finger.open(id, sealed)); }
    @JavascriptInterface public void look(String desk, boolean darkIcons) { app.runOnUiThread(() -> app.look(desk, darkIcons)); }
    @JavascriptInterface public void keyboard() { app.runOnUiThread(app::keyboard); }
    @JavascriptInterface public void awake(boolean on) { app.runOnUiThread(() -> app.awake(on)); }
    @JavascriptInterface public void findVoices(int id) { app.runOnUiThread(() -> voices.find(id)); }
    @JavascriptInterface public void pickVoices(int id) { app.runOnUiThread(() -> voices.pick(id)); }

    @JavascriptInterface public boolean keepStart() { return shelf.start(); }
    @JavascriptInterface public void keepPart(String text) { shelf.part(text); }
    @JavascriptInterface public boolean keepPut(String store, String name) { return shelf.put(store, name); }
    @JavascriptInterface public boolean keepDelete(String store, String name) { return shelf.delete(store, name); }
    @JavascriptInterface public boolean keepEnd(boolean keep) { return shelf.end(keep); }

    /* A file goes to Downloads/Diary, which stays when the app is deleted. It stays hidden, under
       another name, until it is whole. Only then does it take the place of the one before. */

    @JavascriptInterface
    public synchronized boolean fileStart() {
        drop();
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, "saving-" + System.currentTimeMillis() + ".json");
            v.put(MediaStore.Downloads.MIME_TYPE, "application/json");
            v.put(MediaStore.Downloads.RELATIVE_PATH, FOLDER);
            v.put(MediaStore.Downloads.IS_PENDING, 1);
            file = app.getContentResolver().insert(DOWNLOADS, v);
            out = app.getContentResolver().openOutputStream(file);
            return true;
        } catch (IOException | RuntimeException e) { drop(); return false; }
    }

    @JavascriptInterface
    public synchronized boolean filePart(String text) {
        try { out.write(text.getBytes(StandardCharsets.UTF_8)); return true; } catch (IOException | RuntimeException e) { drop(); return false; }
    }

    /** Returns the name the file ended up with, or nothing when it could not be saved. */
    @JavascriptInterface
    public synchronized String fileEnd(String name) {
        if (file == null || !name.matches("[\\w-]+")) { drop(); return ""; }
        try {
            out.close();
            out = null;
            // An app installed again cannot touch the files of the one before, so its own become "name (1)".
            Pattern same = Pattern.compile(name + "( \\(\\d+\\))?\\.json");
            String[] want = {MediaStore.Downloads._ID, MediaStore.Downloads.DISPLAY_NAME};
            try (Cursor c = app.getContentResolver().query(DOWNLOADS, want, "relative_path=?", new String[]{FOLDER}, null)) {
                while (c != null && c.moveToNext()) {
                    if (!same.matcher(c.getString(1)).matches()) continue;
                    try { app.getContentResolver().delete(ContentUris.withAppendedId(DOWNLOADS, c.getLong(0)), null, null); } catch (RuntimeException e) { /* not this app's file: it stays */ }
                }
            }
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name + ".json");
            v.put(MediaStore.Downloads.IS_PENDING, 0);
            app.getContentResolver().update(file, v, null, null);
            try (Cursor c = app.getContentResolver().query(file, want, null, null, null)) {
                file = null;
                return c != null && c.moveToFirst() ? c.getString(1) : "";
            }
        } catch (IOException | RuntimeException e) { drop(); return ""; }
    }

    private void drop() {
        try { if (out != null) out.close(); } catch (IOException e) { /* it is being thrown away */ }
        try { if (file != null) app.getContentResolver().delete(file, null, null); } catch (RuntimeException e) { /* Android clears unfinished files itself */ }
        out = null;
        file = null;
    }
}
