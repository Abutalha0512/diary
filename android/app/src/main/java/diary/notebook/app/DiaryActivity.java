package diary.notebook.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.view.Display;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/** One window holding the book. The pages come from inside the app, at an address that leads nowhere outside it. */
public class DiaryActivity extends Activity {
    static final String HOST = "diary.invalid"; // a name that can never exist on the internet
    private static final String HOME = "https://" + HOST + "/";
    private static final Map<String, String> TYPES = Map.of(
            "html", "text/html", "css", "text/css", "js", "text/javascript", "json", "application/json",
            "svg", "image/svg+xml", "png", "image/png", "webp", "image/webp", "woff2", "font/woff2", "txt", "text/plain");

    private WebView web;
    private FrameLayout root;
    private Voices voices;
    private Shelf shelf;
    private int top, bottom;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // The page never shows in the list of recent apps.
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }

        fluid();
        voices = new Voices(this);
        shelf = new Shelf(this);
        root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener((v, in) -> { fit(in); return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : in.consumeSystemWindowInsets(); });
        setContentView(root);
        open();
    }

    /** Some phones keep an app at 60 frames a second unless it asks for what the screen can do. Battery saver still has the last word. */
    private void fluid() {
        Display screen = Build.VERSION.SDK_INT >= 30 ? getDisplay() : getWindowManager().getDefaultDisplay();
        if (screen == null) return;
        Display.Mode now = screen.getMode();
        float best = now.getRefreshRate();
        for (Display.Mode m : screen.getSupportedModes()) {
            if (m.getPhysicalWidth() == now.getPhysicalWidth() && m.getPhysicalHeight() == now.getPhysicalHeight()) best = Math.max(best, m.getRefreshRate());
        }
        WindowManager.LayoutParams p = getWindow().getAttributes();
        p.preferredRefreshRate = best;
        getWindow().setAttributes(p);
    }

    private void open() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.desk));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setForceDarkAllowed(false); // the diary has a night look of its own
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS); // no password manager gets to keep the lock
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false); // a long voice note takes a moment to unseal after the tap
        s.setTextZoom(100); // the writing has to sit on the ruled lines
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Asks());
        web.addJavascriptInterface(new Bridge(this, voices, shelf), "DiaryApp");
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.requestFocus(); // the page may not listen to the microphone before it has focus
        web.loadUrl(HOME);
    }

    /** The answer to a request the page made through Bridge. */
    void answer(int id, boolean ok, String value) {
        runOnUiThread(() -> web.evaluateJavascript("diaryAnswer(" + id + "," + ok + "," + JSONObject.quote(value) + ")", null));
    }

    /* ---- Fitting around the system bars and the keyboard ---- */

    private void fit(WindowInsets in) {
        int keyboard = 0, left, right;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            keyboard = in.getInsets(WindowInsets.Type.ime()).bottom;
            top = bars.top; bottom = bars.bottom; left = bars.left; right = bars.right;
        } else {
            top = in.getSystemWindowInsetTop(); left = in.getSystemWindowInsetLeft(); right = in.getSystemWindowInsetRight();
            bottom = in.getStableInsetBottom();
            if (in.getSystemWindowInsetBottom() > bottom) keyboard = in.getSystemWindowInsetBottom();
        }
        root.setPadding(left, 0, right, keyboard);
        if (keyboard > 0) bottom = 0;
        tellInsets();
    }

    private void tellInsets() {
        float d = getResources().getDisplayMetrics().density;
        web.evaluateJavascript("globalThis.diaryInsets?.(" + top / d + "," + bottom / d + ")", null);
    }

    void look(String desk, boolean darkIcons) {
        int color;
        try { color = Color.parseColor(desk); } catch (IllegalArgumentException e) { color = getColor(R.color.desk); }
        root.setBackgroundColor(color);
        web.setBackgroundColor(color);
        if (Build.VERSION.SDK_INT >= 30) {
            int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(darkIcons ? both : 0, both);
        } else {
            View v = getWindow().getDecorView();
            int both = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            v.setSystemUiVisibility(darkIcons ? v.getSystemUiVisibility() | both : v.getSystemUiVisibility() & ~both);
        }
    }

    void keyboard() {
        web.requestFocus();
        web.postDelayed(() -> getSystemService(InputMethodManager.class).showSoftInput(web, 0), 120); // once the page has said where the caret is
    }

    void awake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void back() {
        web.evaluateJavascript("globalThis.diaryBack?.() === true", (used) -> { if (!"true".equals(used)) moveTaskToBack(true); });
    }

    @Override
    public void onBackPressed() { back(); } // Android 12 and older

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        root.requestApplyInsets();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        web.destroy();
        shelf.close();
    }

    /* ---- Asking for permissions, and for files ---- */

    private final List<Consumer<Boolean>> allowed = new ArrayList<>();
    private Consumer<Intent> chosen;

    void allow(String permission, Consumer<Boolean> then) {
        if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) { then.accept(true); return; }
        allowed.add(then);
        requestPermissions(new String[]{permission}, 100 + allowed.size() - 1);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] what, int[] results) {
        if (code - 100 >= allowed.size()) return; // Android closed the app while it was asking
        allowed.get(code - 100).accept(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
    }

    void choose(Intent what, Consumer<Intent> then) {
        if (chosen != null) chosen.accept(null);
        chosen = then;
        try { startActivityForResult(what, 1); } catch (android.content.ActivityNotFoundException e) { chosen = null; then.accept(null); }
    }

    /** Goes to the first of these pages that this phone has, and carries on once the owner is back. */
    void visit(Runnable then, Intent... pages) {
        if (chosen != null) chosen.accept(null);
        chosen = (data) -> then.run();
        for (Intent page : pages) {
            try { startActivityForResult(page, 1); return; } catch (android.content.ActivityNotFoundException | SecurityException e) { /* not on this phone: the next one */ }
        }
        chosen = null;
        then.run();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        Consumer<Intent> then = chosen;
        chosen = null;
        if (then != null) then.accept(result == RESULT_OK ? data : null);
    }

    static List<Uri> uris(Intent data) {
        List<Uri> out = new ArrayList<>();
        if (data == null) return out;
        ClipData many = data.getClipData();
        if (many != null) for (int i = 0; i < many.getItemCount(); i++) out.add(many.getItemAt(i).getUri());
        else if (data.getData() != null) out.add(data.getData());
        return out;
    }

    private class Asks extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest r) {
            boolean mic = HOST.equals(r.getOrigin().getHost()) && List.of(r.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
            if (!mic) { r.deny(); return; }
            allow(Manifest.permission.RECORD_AUDIO, (yes) -> {
                if (yes) r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); else r.deny();
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> then, FileChooserParams p) {
            String[] accept = p.getAcceptTypes();
            boolean pictures = accept.length > 0 && accept[0].startsWith("image/");
            Intent i = pictures
                    ? new Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
                    : new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*") // backups are not always labelled as JSON
                            .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Download/Diary"));
            i.addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            choose(i, (data) -> then.onReceiveValue(data == null ? null : uris(data).toArray(new Uri[0])));
            return true;
        }
    }

    /* ---- Serving the pages ---- */

    private class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String path = u.getPath() == null || u.getPath().length() < 2 ? "index.html" : u.getPath().substring(1);
            if (HOST.equals(u.getHost()) && !path.contains("..")) {
                try {
                    if (path.startsWith("voice/")) return reply("application/octet-stream", voices.open(path.substring(6)));
                    if (path.startsWith("kept/")) return reply("application/json", kept(u.getPathSegments()));
                    InputStream in = getAssets().open("www/" + path);
                    return reply(TYPES.getOrDefault(path.substring(path.lastIndexOf('.') + 1), "application/octet-stream"), in);
                } catch (IOException | SecurityException e) { /* answered below */ }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", Map.of(), null);
        }

        /** kept/entries, kept/entries/names, kept/entries/one/the-name */
        private InputStream kept(List<String> at) throws IOException {
            if (at.size() == 4 && at.get(2).equals("one")) return shelf.one(at.get(1), at.get(3));
            return at.size() == 3 ? shelf.names(at.get(1)) : shelf.all(at.get(1));
        }

        private WebResourceResponse reply(String type, InputStream in) {
            return new WebResourceResponse(type, type.startsWith("text") ? "utf-8" : null, 200, "OK", Map.of("Cache-Control", "no-store"), in);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }

        @Override
        public void onPageFinished(WebView v, String url) { tellInsets(); }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { // Android took the memory back: open the book again, locked
            root.removeView(web);
            web.destroy();
            open();
            return true;
        }
    }
}
