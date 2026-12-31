package diary.notebook.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.FileNotFoundException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/** Recordings made before the diary. The page gets a list, and can read only what is on that list. */
class Voices {
    /** Where recorders keep their files: Recordings/, Sounds/, MIUI/sound_recorder/, Music/Recorder/ and so on. */
    private static final Pattern RECORDED = Pattern.compile("(?i)record|voice|sounds/|memo|dictaphone");
    private static final Pattern CALL = Pattern.compile("(?i)call");
    private static final int MOST = 500;

    private final DiaryActivity app;
    private final Map<String, Uri> listed = new ConcurrentHashMap<>();

    Voices(DiaryActivity app) { this.app = app; }

    InputStream open(String token) throws FileNotFoundException {
        Uri u = listed.get(token);
        InputStream in = u == null ? null : app.getContentResolver().openInputStream(u);
        if (in == null) throw new FileNotFoundException();
        return in;
    }

    void find(int id) {
        String permission = Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE;
        app.allow(permission, (yes) -> {
            if (yes) work(id, this::search); else app.answer(id, false, "denied");
        });
    }

    void pick(int id) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/*", "application/ogg", "video/3gpp", "video/mp4"})
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        app.choose(i, (data) -> { List<Uri> uris = DiaryActivity.uris(data); work(id, () -> describe(uris)); });
    }

    private interface Job { JSONArray run() throws JSONException; }

    private void work(int id, Job job) {
        new Thread(() -> {
            try { app.answer(id, true, job.run().toString()); } catch (JSONException | RuntimeException e) { app.answer(id, false, "read"); }
        }).start();
    }

    private JSONArray search() throws JSONException {
        listed.clear();
        JSONArray found = new JSONArray();
        Uri audio = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL);
        String[] want = {"_id", "_display_name", "mime_type", "date_modified", "_size", "duration", "relative_path", "datetaken"};
        String sounds = "is_ringtone=0 AND is_alarm=0 AND is_notification=0 AND _size>0";
        try (Cursor c = app.getContentResolver().query(audio, want, sounds, null, "date_modified DESC")) {
            while (c != null && c.moveToNext() && found.length() < MOST) {
                String folder = c.getString(6) == null ? "" : c.getString(6), name = c.getString(1);
                if (name == null) continue;
                boolean song = folder.startsWith("Music/"); // there, a title like "The Voice" says nothing
                if (!RECORDED.matcher(folder).find() && (song || !RECORDED.matcher(name).find())) continue;
                found.put(item(ContentUris.withAppendedId(audio, c.getLong(0)), name, c.getString(2), c.getLong(3) * 1000, c.getLong(4))
                        .put("secs", c.getLong(5) / 1000.0).put("stamp", c.getLong(7)).put("call", CALL.matcher(folder + name).find()));
            }
        }
        return found;
    }

    private JSONArray describe(List<Uri> uris) throws JSONException {
        listed.clear();
        JSONArray found = new JSONArray();
        ContentResolver files = app.getContentResolver();
        for (Uri u : uris) {
            try (Cursor c = files.query(u, null, null, null, null)) {
                if (c == null || !c.moveToFirst()) continue;
                int name = c.getColumnIndex(OpenableColumns.DISPLAY_NAME), size = c.getColumnIndex(OpenableColumns.SIZE);
                int changed = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                found.put(item(u, name < 0 ? "Voice note" : c.getString(name), files.getType(u), changed < 0 ? 0 : c.getLong(changed), size < 0 ? 0 : c.getLong(size)));
            }
        }
        return found;
    }

    private JSONObject item(Uri u, String name, String type, long modified, long size) throws JSONException {
        String token = UUID.randomUUID().toString();
        listed.put(token, u);
        return new JSONObject().put("url", "/voice/" + token).put("name", name).put("type", type == null ? "" : type).put("modified", modified).put("size", size);
    }
}
