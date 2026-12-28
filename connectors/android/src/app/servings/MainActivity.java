package app.servings;

import android.app.Activity;
import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** The Android connector: native camera first, with the shared app (core/ and ui/, in a WebView) loading behind it. See core/connector.js for the contract. Also files, key storage and API calls. */
public class MainActivity extends Activity implements Cam.Listener, CaptureScreen.Actions {
    private static final String ORIGIN = "https://servings.invalid/";
    private static final int GALLERY = 2, EXPORT = 3, PERMISSION = 4, SPEECH = 5, IMPORT = 6, HEALTH = 7;
    private static final int MAX_EDGE = 2048;
    private static final long AWAY = 5 * 60 * 1000;
    private static final String[] TABS = {"diary", "feed", "camera", "stats", "goals"}, NAMES = {"Today", "Feed", "Add", "Stats", "Goals"};
    private static final int[] ICONS = {R.drawable.ic_diary, R.drawable.ic_feed, R.drawable.ic_camera, R.drawable.ic_stats, R.drawable.ic_goals};

    private WebView web;
    private FrameLayout stage;
    private LinearLayout nav;
    private CaptureScreen capture;
    private Cam cam;
    private KeyVault vault;
    private Health health;
    private long healthAsked;
    private SharedPreferences prefs;
    private File data, photos;
    private String exportText;
    private volatile String tab = "camera";
    private boolean resumed, dictateToWeb;
    private long leftAt;
    private final ExecutorService io = Executors.newFixedThreadPool(3);

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        saveCrashes();
        vault = new KeyVault(this);
        health = new Health(this);
        prefs = getSharedPreferences("app", MODE_PRIVATE);
        data = new File(getFilesDir(), "data");
        photos = new File(getFilesDir(), "photos");
        data.mkdirs();
        photos.mkdirs();

        Typeface medium = Typeface.createFromAsset(getAssets(), "figtree-500.ttf");
        Typeface semi = Typeface.createFromAsset(getAssets(), "figtree-600.ttf");
        final LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.BLACK);
        stage = new FrameLayout(this);
        capture = new CaptureScreen(this, medium, semi, this);
        stage.addView(capture, new FrameLayout.LayoutParams(-1, -1));
        root.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));
        nav = buildNav(medium);
        root.addView(nav, new LinearLayout.LayoutParams(-1, dp(66)));
        // Give the keyboard the room: hide the tab bar while it is up.
        root.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override public void onLayoutChange(View v, int l, int t, int r, int b, int a1, int a2, int a3, int a4) {
                final int vis = b - t < getResources().getDisplayMetrics().heightPixels * 0.75f ? View.GONE : View.VISIBLE;
                if (nav.getVisibility() != vis) nav.post(new Runnable() {
                    @Override public void run() { nav.setVisibility(vis); }
                });
            }
        });
        setContentView(root);
        cam = new Cam(this, capture.texture, this);

        if (state != null) {
            ArrayList<String> kept = state.getStringArrayList("photos");
            capture.setMode(state.getBoolean("ask"));
            if (kept != null) for (String id : kept) capture.add(id, thumb(id));
        }
        String start = state != null ? state.getString("tab", "camera") : vault.has() ? "camera" : "goals";
        show(start);
        // Normally the first camera frame triggers this; the timer covers a missing or refused camera.
        stage.postDelayed(new Runnable() { @Override public void run() { loadWeb(); } }, 1200);
    }

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private LinearLayout buildNav(Typeface font) {
        LinearLayout bar = new LinearLayout(this);
        bar.setBackgroundColor(CaptureScreen.CARD);
        for (int i = 0; i < TABS.length; i++) {
            final String name = TABS[i];
            LinearLayout b = new LinearLayout(this);
            b.setOrientation(LinearLayout.VERTICAL);
            b.setGravity(Gravity.CENTER);
            ImageView icon = new ImageView(this);
            icon.setImageResource(ICONS[i]);
            icon.setScaleType(ImageView.ScaleType.CENTER);
            b.addView(icon, new LinearLayout.LayoutParams(dp(56), dp(32)));
            TextView t = new TextView(this);
            t.setText(NAMES[i]);
            t.setTextSize(12);
            t.setTypeface(font);
            t.setSingleLine();
            // A vertical LinearLayout stretches children to full width by default, which left-aligned the label.
            t.setGravity(Gravity.CENTER_HORIZONTAL);
            b.addView(t, new LinearLayout.LayoutParams(-1, -2));
            b.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { show(name); } });
            bar.addView(b, new LinearLayout.LayoutParams(0, -1, 1));
        }
        return bar;
    }

    private void show(String name) {
        tab = name;
        boolean camera = "camera".equals(name);
        for (int i = 0; i < TABS.length; i++) {
            LinearLayout b = (LinearLayout) nav.getChildAt(i);
            boolean on = TABS[i].equals(name);
            ImageView icon = (ImageView) b.getChildAt(0);
            icon.setColorFilter(on ? CaptureScreen.BLUE : Color.WHITE);
            GradientDrawable pill = new GradientDrawable();
            pill.setCornerRadius(dp(16));
            pill.setColor(on ? 0xFF001A33 : 0);
            icon.setBackground(pill);
            ((TextView) b.getChildAt(1)).setTextColor(on ? CaptureScreen.BLUE : Color.WHITE);
            b.setSelected(on);
        }
        View focus = getCurrentFocus();
        if (focus != null) ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(focus.getWindowToken(), 0);
        if (!camera) loadWeb();
        if (web != null) web.setVisibility(camera ? View.INVISIBLE : View.VISIBLE);
        capture.setVisibility(camera ? View.VISIBLE : View.INVISIBLE);
        if (!camera) js("window.onTab&&onTab(" + JSONObject.quote(name) + ")");
        updateCamera();
    }

    private void updateCamera() {
        boolean want = resumed && "camera".equals(tab);
        if (want && !cam.allowed()) {
            capture.show("Tap to allow the camera.\n\nYou can also use the gallery or type what you ate.");
            if (!prefs.getBoolean("asked", false)) askCamera();
        } else if (want) {
            capture.show(null);
            cam.start();
        } else {
            cam.stop();
            capture.setTorch(false);
            capture.busy(-99); // a shot cut off by leaving never reports back
        }
    }

    @Override public void askCamera() {
        if (cam.allowed()) { updateCamera(); return; }
        if (prefs.getBoolean("asked", false) && !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
            open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())), 0);
            return;
        }
        prefs.edit().putBoolean("asked", true).apply();
        requestPermissions(new String[] {Manifest.permission.CAMERA}, PERMISSION);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code != HEALTH) { updateCamera(); return; }
        // Android answers at once, without showing anything, after two refusals. Then only its settings can turn this on.
        if (!"on".equals(health.status()) && System.currentTimeMillis() - healthAsked < 700)
            open(new Intent("android.health.connect.action.HEALTH_HOME_SETTINGS"), 0);
        tellHealth(null);
    }

    private void tellHealth(String json) {
        js("window.onHealth&&onHealth(" + JSONObject.quote(health.status()) + "," + (json == null ? "null" : JSONObject.quote(json)) + ")");
    }

    private void loadWeb() {
        if (web != null || isDestroyed()) return;
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setTextZoom(100);
        web.setBackgroundColor(Color.BLACK);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return serve(r.getUrl());
            }
            @SuppressWarnings("deprecation")
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                if (url.startsWith("https://")) open(new Intent(Intent.ACTION_VIEW, Uri.parse(url)), 0);
                return true;
            }
        });
        web.setVisibility("camera".equals(tab) ? View.INVISIBLE : View.VISIBLE);
        stage.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(ORIGIN + "index.html");
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (leftAt > 0 && System.currentTimeMillis() - leftAt > AWAY && vault.has()) show("camera");
        else updateCamera();
        leftAt = 0;
        js("window.onResumeApp&&onResumeApp()");
    }

    @Override protected void onPause() {
        super.onPause();
        resumed = false;
        leftAt = System.currentTimeMillis();
        updateCamera();
    }

    @Override protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        b.putStringArrayList("photos", capture.photos);
        b.putString("tab", tab);
        b.putBoolean("ask", capture.asking());
    }

    @Override protected void onDestroy() {
        cam.destroy();
        io.shutdown();
        if (web != null) web.destroy();
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        if ("camera".equals(tab) || web == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("!!(window.onBack&&onBack())", new android.webkit.ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) {
                if ("true".equals(handled)) return;
                if (vault.has()) { capture.setMode(false); show("camera"); } else moveTaskToBack(true);
            }
        });
    }

    /** Keeps the last crash so it can be read under Goals. */
    private void saveCrashes() {
        final Thread.UncaughtExceptionHandler old = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override public void uncaughtException(Thread t, Throwable e) {
                try {
                    StringWriter w = new StringWriter();
                    e.printStackTrace(new PrintWriter(w));
                    write(new File(getFilesDir(), "crash.txt"), w.toString().getBytes("UTF-8"));
                } catch (Throwable x) { /* nothing more to do */ }
                if (old != null) old.uncaughtException(t, e);
            }
        });
    }

    // ---- camera and capture screen ----

    @Override public void onFirstFrame() {
        stage.postDelayed(new Runnable() { @Override public void run() { loadWeb(); } }, 150);
    }

    @Override public void onShot(final byte[] jpeg) {
        io.execute(new Runnable() { @Override public void run() {
            File t = null;
            try {
                t = File.createTempFile("shot", ".jpg", getCacheDir());
                write(t, jpeg);
                importPhoto(t);
            } catch (Throwable e) { toast("Couldn't save that photo"); } finally { if (t != null) t.delete(); }
            busy(-1);
        } });
    }

    @Override public void onCameraError(final String m) {
        runOnUiThread(new Runnable() { @Override public void run() {
            if (m.startsWith("The camera is unavailable")) capture.show(m); else toast(m);
            capture.busy(-1);
        } });
    }

    private void busy(final int n) {
        runOnUiThread(new Runnable() { @Override public void run() { capture.busy(n); } });
    }

    @Override public void shoot() { cam.shoot(); }
    @Override public void torch(boolean on) { cam.setTorch(on); }

    @Override public void gallery() {
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.setType("image/*");
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        open(i, GALLERY);
    }

    @Override public void dictate() { listen(false); }

    /** Uses the phone's own speech screen, so this app never needs microphone access. */
    private void listen(boolean toWeb) {
        dictateToWeb = toWeb;
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_PROMPT, "What did you eat, and how much?");
        open(i, SPEECH);
    }

    @Override public void removed(String id) {
        try { photo(id).delete(); } catch (IOException e) { /* already gone */ }
    }

    /** Saved to disk first, so an entry survives even if the diary hasn't loaded yet. */
    @Override public void log(ArrayList<String> ids, String note, boolean ask) {
        synchronized (prefs) {
            try {
                JSONArray q = new JSONArray(prefs.getString("queue", "[]"));
                q.put(new JSONObject().put("photos", new JSONArray(ids)).put("note", note).put("ask", ask).put("at", System.currentTimeMillis()));
                prefs.edit().putString("queue", q.toString()).commit();
            } catch (org.json.JSONException e) { toast("Couldn't save that entry"); return; }
        }
        show("diary");
        js("window.onQueue&&onQueue()");
    }

    private Bitmap thumb(String id) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = 8;
            return BitmapFactory.decodeFile(photo(id).getPath(), o);
        } catch (IOException e) { return null; }
    }

    /** Serves the bundled UI and saved photos. Everything else is refused, so the page has no network access. */
    private WebResourceResponse serve(Uri u) {
        try {
            if ("servings.invalid".equals(u.getHost())) {
                String p = u.getPath().substring(1);
                if (p.startsWith("thumb/"))
                    return new WebResourceResponse("image/jpeg", null, new FileInputStream(small(p.substring(6))));
                if (p.startsWith("photo/"))
                    return new WebResourceResponse("image/jpeg", null, new FileInputStream(photo(p.substring(6))));
                String type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript"
                        : p.endsWith(".css") ? "text/css" : "font/woff2";
                return new WebResourceResponse(type, "utf-8", getAssets().open(p));
            }
        } catch (IOException e) { /* falls through to 404 */ }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    private File photo(String id) throws IOException {
        if (!id.matches("[a-f0-9-]{36}")) throw new IOException("bad photo id");
        return new File(photos, id + ".jpg");
    }

    /** A 480 px copy for lists and the grid, made once and kept in the cache. */
    private File small(String id) throws IOException {
        File src = photo(id), dir = new File(getCacheDir(), "small"), out = new File(dir, id + ".jpg");
        if (out.exists()) return out;
        dir.mkdirs();
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = 4;
        Bitmap b = BitmapFactory.decodeFile(src.getPath(), o);
        if (b == null) return src;
        File t = File.createTempFile("small", ".tmp", dir);
        FileOutputStream f = new FileOutputStream(t);
        try { b.compress(Bitmap.CompressFormat.JPEG, 85, f); } finally { f.close(); }
        return t.renameTo(out) ? out : src;
    }

    private File dataFile(String name) {
        if (!name.matches("[a-z0-9-]{1,40}")) throw new IllegalArgumentException("bad name");
        return new File(data, name + ".json");
    }

    private void js(final String code) {
        runOnUiThread(new Runnable() {
            @Override public void run() { if (web != null && !isDestroyed()) web.evaluateJavascript(code, null); }
        });
    }

    private void toast(final String s) {
        runOnUiThread(new Runnable() {
            @Override public void run() { Toast.makeText(MainActivity.this, s, Toast.LENGTH_LONG).show(); }
        });
    }

    private void open(final Intent i, final int code) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (code == 0) startActivity(i); else startActivityForResult(i, code);
                } catch (ActivityNotFoundException e) {
                    toast("No app on this phone can do that");
                }
            }
        });
    }

    @Override protected void onActivityResult(final int code, int result, final Intent in) {
        if (result != RESULT_OK || in == null) return;
        if (code == SPEECH) {
            ArrayList<String> said = in.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (said == null || said.isEmpty()) return;
            if (dictateToWeb) js("window.onDictate&&onDictate(" + JSONObject.quote(said.get(0)) + ")");
            else capture.dictated(said.get(0));
            return;
        }
        io.execute(new Runnable() {
            @Override public void run() {
                try {
                    if (code == EXPORT) {
                        OutputStream o = getContentResolver().openOutputStream(in.getData());
                        try { o.write(exportText.getBytes("UTF-8")); } finally { o.close(); }
                        toast("Exported");
                        return;
                    }
                    if (code == IMPORT) {
                        InputStream is = getContentResolver().openInputStream(in.getData());
                        String text;
                        try { text = new String(read(is), "UTF-8"); } finally { is.close(); }
                        js("window.onImport&&onImport(" + JSONObject.quote(text) + ")");
                        return;
                    }
                    List<Uri> uris = new ArrayList<Uri>();
                    ClipData clip = in.getClipData();
                    if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
                    else if (in.getData() != null) uris.add(in.getData());
                    for (Uri u : uris) {
                        File tmp = File.createTempFile("pick", ".img", getCacheDir());
                        try {
                            InputStream is = getContentResolver().openInputStream(u);
                            try { write(tmp, read(is)); } finally { is.close(); }
                            importPhoto(tmp);
                        } finally { tmp.delete(); }
                    }
                } catch (Throwable e) {
                    toast(code == EXPORT ? "Couldn't export" : code == IMPORT ? "Couldn't read that file" : "Couldn't read that photo");
                }
            }
        });
    }

    /** Shrinks, turns upright and stores a photo. Re-encoding also drops its location data. */
    private void importPhoto(File src) throws IOException {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(src.getPath(), o);
        int edge = Math.max(o.outWidth, o.outHeight);
        if (edge <= 0) throw new IOException("not an image");
        o.inJustDecodeBounds = false;
        o.inSampleSize = 1;
        while (edge / (o.inSampleSize * 2) >= MAX_EDGE) o.inSampleSize *= 2;
        Bitmap b = BitmapFactory.decodeFile(src.getPath(), o);
        if (b == null) throw new IOException("not an image");
        Matrix m = new Matrix();
        float s = Math.min(1f, (float) MAX_EDGE / Math.max(b.getWidth(), b.getHeight()));
        m.postScale(s, s);
        int turn = 0;
        try {
            int e = new ExifInterface(src.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
            turn = e == 6 ? 90 : e == 3 ? 180 : e == 8 ? 270 : 0;
        } catch (IOException e) { /* no EXIF */ }
        m.postRotate(turn);
        b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        final String id = UUID.randomUUID().toString();
        FileOutputStream f = new FileOutputStream(photo(id));
        try { b.compress(Bitmap.CompressFormat.JPEG, 88, f); } finally { f.close(); }
        final Bitmap small = thumb(id);
        runOnUiThread(new Runnable() { @Override public void run() { capture.add(id, small); } });
    }

    private static byte[] read(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n);
        return o.toByteArray();
    }

    private static byte[] read(File f) throws IOException {
        InputStream in = new FileInputStream(f);
        try { return read(in); } finally { in.close(); }
    }

    private static void write(File f, byte[] b) throws IOException {
        FileOutputStream o = new FileOutputStream(f);
        try { o.write(b); o.getFD().sync(); } finally { o.close(); }
    }

    /** Replaces {"type":"photo","id":...} blocks with real base64 image blocks. */
    private void fillPhotos(JSONObject body) throws Exception {
        JSONArray msgs = body.getJSONArray("messages");
        for (int i = 0; i < msgs.length(); i++) {
            JSONArray c = msgs.getJSONObject(i).optJSONArray("content");
            for (int j = 0; c != null && j < c.length(); j++) {
                JSONObject b = c.getJSONObject(j);
                if (!"photo".equals(b.optString("type"))) continue;
                String d = Base64.encodeToString(read(photo(b.getString("id"))), Base64.NO_WRAP);
                c.put(j, new JSONObject().put("type", "image").put("source", new JSONObject()
                        .put("type", "base64").put("media_type", "image/jpeg").put("data", d)));
            }
        }
    }

    private void callApi(String id, String json) {
        int status = 0;
        String out;
        HttpURLConnection c = null;
        try {
            String key = vault.get();
            if (key == null) throw new IOException("nokey");
            JSONObject req = new JSONObject(json), body = req.getJSONObject("body"), headers = req.getJSONObject("headers");
            fillPhotos(body);
            c = (HttpURLConnection) new URL("https://api.anthropic.com/v1/messages").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(20000);
            c.setReadTimeout(240000);
            c.setDoOutput(true);
            for (java.util.Iterator<String> i = headers.keys(); i.hasNext(); ) {
                String h = i.next();
                c.setRequestProperty(h, headers.getString(h));
            }
            c.setRequestProperty("x-api-key", key); // the key only ever goes to the address above
            byte[] b = body.toString().getBytes("UTF-8");
            c.setFixedLengthStreamingMode(b.length);
            OutputStream o = c.getOutputStream();
            o.write(b);
            o.close();
            status = c.getResponseCode();
            InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream();
            out = in == null ? "" : new String(read(in), "UTF-8");
        } catch (java.net.UnknownHostException e) {
            status = 0;
            out = "offline";
        } catch (java.net.SocketTimeoutException e) {
            status = 0;
            out = "timeout";
        } catch (Exception e) {
            status = 0;
            out = e.getMessage() == null ? "Something went wrong" : e.getMessage();
        } finally {
            if (c != null) c.disconnect();
        }
        js("onApi(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(out) + ")");
    }

    private final class Bridge {
        @JavascriptInterface public String read(String name) {
            try {
                File f = dataFile(name);
                return f.exists() ? new String(MainActivity.read(f), "UTF-8") : null;
            } catch (IOException e) { return null; }
        }

        @JavascriptInterface public synchronized boolean write(String name, String json) {
            try {
                File f = dataFile(name), t = new File(data, name + ".tmp");
                MainActivity.write(t, json.getBytes("UTF-8"));
                return t.renameTo(f);
            } catch (IOException e) { return false; }
        }

        @JavascriptInterface public String list() {
            JSONArray a = new JSONArray();
            String[] names = data.list();
            if (names != null) {
                Arrays.sort(names);
                for (String n : names) if (n.endsWith(".json")) a.put(n.substring(0, n.length() - 5));
            }
            return a.toString();
        }

        @JavascriptInterface public boolean hasKey() { return vault.has(); }

        @JavascriptInterface public boolean setKey(String k) {
            try { vault.set(k.trim()); return true; } catch (Exception e) { return false; }
        }

        @JavascriptInterface public String country() { return java.util.Locale.getDefault().getCountry(); }

        @JavascriptInterface public String takeQueue() {
            synchronized (prefs) {
                String q = prefs.getString("queue", "[]");
                prefs.edit().remove("queue").commit();
                return q;
            }
        }

        @JavascriptInterface public boolean hasPhoto(String id) {
            try { return photo(id).exists(); } catch (IOException e) { return false; }
        }

        @JavascriptInterface public void dictate() {
            runOnUiThread(new Runnable() { @Override public void run() { listen(true); } });
        }

        @JavascriptInterface public void restore() {
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.setType("*/*"); // some file apps don't recognise .json
            i.addCategory(Intent.CATEGORY_OPENABLE);
            open(i, IMPORT);
        }

        @JavascriptInterface public String tab() { return tab; }

        @JavascriptInterface public void go(final String name) {
            runOnUiThread(new Runnable() { @Override public void run() { show(name); } });
        }

        /** Opens the camera ready for fridge photos. */
        @JavascriptInterface public void ask() {
            runOnUiThread(new Runnable() { @Override public void run() { capture.setMode(true); show("camera"); } });
        }

        @JavascriptInterface public String health() { return health.status(); }

        @JavascriptInterface public void healthAsk() {
            runOnUiThread(new Runnable() { @Override public void run() {
                healthAsked = System.currentTimeMillis();
                requestPermissions(Health.PERMISSIONS, HEALTH);
            } });
        }

        @JavascriptInterface public void healthRead(final int days) {
            io.execute(new Runnable() { @Override public void run() {
                String out;
                try { out = health.read(days).toString(); } catch (Throwable e) {
                    Throwable t = e instanceof java.lang.reflect.InvocationTargetException && e.getCause() != null ? e.getCause() : e;
                    out = "{\"error\":" + JSONObject.quote(t.getClass().getSimpleName() + (t.getMessage() == null ? "" : ": " + t.getMessage())) + "}";
                }
                tellHealth(out);
            } });
        }

        @JavascriptInterface public String crash() {
            try { return new String(MainActivity.read(new File(getFilesDir(), "crash.txt")), "UTF-8"); }
            catch (IOException e) { return null; }
        }

        @JavascriptInterface public void deletePhoto(String id) {
            try { photo(id).delete(); } catch (IOException e) { /* already gone */ }
        }

        @JavascriptInterface public void api(final String id, final String body) {
            io.execute(new Runnable() { @Override public void run() { callApi(id, body); } });
        }

        @JavascriptInterface public void export(String name, String json) {
            exportText = json;
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.setType("application/json");
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.putExtra(Intent.EXTRA_TITLE, name);
            open(i, EXPORT);
        }
    }
}
