package diary.notebook.app;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteDoneException;
import android.database.sqlite.SQLiteOpenHelper;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Where the diary is kept. A web view's own storage may be cleared by the system when the phone is nearly
 * full; a database of the app's own is not. Everything arrives here already encrypted, as lines of JSON.
 */
class Shelf extends SQLiteOpenHelper {
    private final ByteArrayOutputStream value = new ByteArrayOutputStream();

    Shelf(Context c) {
        super(c, "diary.db", 1, new SQLiteDatabase.OpenParams.Builder().addOpenFlags(SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING)
                .setSynchronousMode("FULL").build()); // a saved page survives the battery running out
    }

    @Override
    public void onCreate(SQLiteDatabase db) { db.execSQL("CREATE TABLE kept (store TEXT NOT NULL, name TEXT NOT NULL, value BLOB NOT NULL, PRIMARY KEY (store, name))"); }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) { /* there is only version 1 */ }

    /* ---- Writing. The page sends one change after another, all on the same thread: all of them land, or none. ---- */

    boolean start() {
        try {
            SQLiteDatabase db = getWritableDatabase();
            while (db.inTransaction()) db.endTransaction(); // the page was closed halfway through an earlier one
            value.reset();
            db.beginTransaction();
            return true;
        } catch (RuntimeException e) { return false; }
    }

    void part(String text) { byte[] b = text.getBytes(StandardCharsets.UTF_8); value.write(b, 0, b.length); }

    boolean put(String store, String name) {
        try {
            ContentValues v = new ContentValues();
            v.put("store", store);
            v.put("name", name);
            v.put("value", value.toByteArray());
            value.reset();
            getWritableDatabase().insertWithOnConflict("kept", null, v, SQLiteDatabase.CONFLICT_REPLACE);
            return true;
        } catch (RuntimeException e) { return false; }
    }

    /** name null: everything in that store. */
    boolean delete(String store, String name) {
        try {
            if (name == null) getWritableDatabase().delete("kept", "store=?", new String[]{store});
            else getWritableDatabase().delete("kept", "store=? AND name=?", new String[]{store, name});
            return true;
        } catch (RuntimeException e) { return false; }
    }

    boolean end(boolean keep) {
        try {
            SQLiteDatabase db = getWritableDatabase();
            if (keep) db.setTransactionSuccessful();
            db.endTransaction();
            return keep;
        } catch (RuntimeException e) { return false; }
    }

    /* ---- Reading ---- */

    /** One record, or nothing at all when there is none. */
    InputStream one(String store, String name) throws IOException {
        try {
            // Handed over as a file, because a query result cannot hold more than about 2 MB.
            ParcelFileDescriptor f = DatabaseUtils.blobFileDescriptorForQuery(getReadableDatabase(), "SELECT value FROM kept WHERE store=? AND name=?", new String[]{store, name});
            return f == null ? nothing() : new ParcelFileDescriptor.AutoCloseInputStream(f);
        } catch (SQLiteDoneException e) { return nothing(); } catch (RuntimeException e) { throw new IOException(e); }
    }

    /** Every record of a store, a line each. */
    InputStream all(String store) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (String name : list(store)) {
            try (InputStream in = one(store, name)) { copy(in, out); }
            out.write('\n');
        }
        return new ByteArrayInputStream(out.toByteArray());
    }

    InputStream names(String store) throws IOException {
        return new ByteArrayInputStream(new JSONArray(list(store)).toString().getBytes(StandardCharsets.UTF_8));
    }

    private List<String> list(String store) throws IOException {
        List<String> names = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT name FROM kept WHERE store=?", new String[]{store})) {
            while (c.moveToNext()) names.add(c.getString(0));
        } catch (RuntimeException e) { throw new IOException(e); }
        return names;
    }

    private static InputStream nothing() { return new ByteArrayInputStream(new byte[0]); }

    private static void copy(InputStream in, ByteArrayOutputStream out) throws IOException {
        byte[] b = new byte[64 * 1024];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    }
}
