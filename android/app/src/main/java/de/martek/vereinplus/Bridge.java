package de.martek.vereinplus;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Schnittstelle der Web-Seite zur App (window.AndroidBridge, siehe src/android/bridge.ts):
 * Dateien der Engine, Netzabrufe ohne die CORS-Grenze der WebView, Datei wählen, Teilen, Links, Mail, Backups.
 * Antworten gehen über window.__android an die Seite zurück.
 */
public class Bridge {
    private static final String TAG = "VereinPlus";
    private static final int PICK = 41;

    private final Activity activity;
    private final WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<Integer, HttpURLConnection> running = new ConcurrentHashMap<>();
    /** Dateien der Engine (Pfade wie /userData/…) */
    private final File store;
    /** Backups und andere Dokumente (Pfade relativ) */
    private final File documents;
    private int pickId = -1;
    private final Native target;

    /** Empfänger der Antworten und Meldungen der Engine (EngineHost.kt) */
    public interface Native {
        void reply(int id, boolean ok, String json);

        void emit(String name, String json);
    }

    Bridge(Activity activity, WebView web, Native target) {
        this.activity = activity;
        this.web = web;
        this.target = target;
        this.store = new File(activity.getFilesDir(), "engine");
        this.documents = new File(activity.getFilesDir(), "Documents");
        store.mkdirs();
        documents.mkdirs();
    }

    void close() {
        pool.shutdownNow();
    }

    /** JavaScript auf dem Hauptthread ausführen */
    private void js(String script) {
        main.post(() -> web.evaluateJavascript(script, null));
    }

    private static String q(String s) {
        return s == null ? "null" : JSONObject.quote(s);
    }

    private static File inside(File base, String path) throws IOException {
        File f = new File(base, path.replaceFirst("^/+", ""));
        if (!f.getCanonicalPath().startsWith(base.getCanonicalPath() + File.separator)) throw new IOException("Ungültiger Pfad");
        return f;
    }

    /** Antwort auf __android.call/view (läuft auf einem Thread der WebView) */
    @JavascriptInterface
    public void reply(int id, boolean ok, String json) {
        target.reply(id, ok, json);
    }

    /** Meldung der Engine: state oder progress */
    @JavascriptInterface
    public void emit(String name, String json) {
        target.emit(name, json);
    }

    @JavascriptInterface
    public void log(String level, String message) {
        if ("error".equals(level)) Log.e(TAG, message);
        else Log.w(TAG, message);
    }

    // ---------- Dateien der Engine ----------

    @JavascriptInterface
    public String readAll() {
        JSONObject out = new JSONObject();
        try {
            collect(store, "", out);
        } catch (Exception e) {
            Log.e(TAG, "readAll", e);
        }
        return out.toString();
    }

    private void collect(File dir, String prefix, JSONObject out) throws IOException, JSONException {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            String path = prefix + "/" + f.getName();
            if (f.isDirectory()) collect(f, path, out);
            else out.put(path, Base64.encodeToString(Files.readAllBytes(f.toPath()), Base64.NO_WRAP));
        }
    }

    @JavascriptInterface
    public void writeFile(String path, String base64) {
        try {
            File f = inside(store, path);
            if (base64 == null) {
                f.delete();
                return;
            }
            f.getParentFile().mkdirs();
            File tmp = new File(f.getPath() + ".part");
            try (OutputStream o = new FileOutputStream(tmp)) {
                o.write(Base64.decode(base64, Base64.DEFAULT));
            }
            if (!tmp.renameTo(f)) throw new IOException("Umbenennen fehlgeschlagen");
        } catch (Exception e) {
            Log.e(TAG, "writeFile " + path, e);
        }
    }

    // ---------- Dokumente (Backups) ----------

    @JavascriptInterface
    public String docList(String dir) {
        JSONArray out = new JSONArray();
        try {
            File[] list = inside(documents, dir).listFiles();
            if (list != null) for (File f : list) {
                if (f.isFile()) out.put(new JSONObject().put("name", f.getName()).put("size", f.length()));
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    @JavascriptInterface
    public String docRead(String path) {
        try {
            File f = inside(documents, path);
            return f.isFile() ? Base64.encodeToString(Files.readAllBytes(f.toPath()), Base64.NO_WRAP) : null;
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public String docWrite(String path, String base64) {
        try {
            File f = inside(documents, path);
            if (base64 == null) {
                f.delete();
                return "";
            }
            f.getParentFile().mkdirs();
            File tmp = new File(f.getPath() + ".part");
            try (OutputStream o = new FileOutputStream(tmp)) {
                o.write(Base64.decode(base64, Base64.DEFAULT));
            }
            if (!tmp.renameTo(f)) return "Die Datei ließ sich nicht speichern.";
            return "";
        } catch (Exception e) {
            return e.getMessage() == null ? "Fehler beim Speichern" : e.getMessage();
        }
    }

    // ---------- Netz ----------

    @JavascriptInterface
    public void fetch(int id, String url, String method, String headersJson, String bodyBase64) {
        pool.execute(() -> {
            HttpURLConnection c = null;
            try {
                URL u = new URL(url);
                if (!"https".equals(u.getProtocol()) && !"http".equals(u.getProtocol())) throw new IOException("Nur http und https");
                c = (HttpURLConnection) u.openConnection();
                running.put(id, c);
                c.setRequestMethod(method);
                c.setConnectTimeout(20000);
                c.setReadTimeout(300000);
                c.setInstanceFollowRedirects(true);
                JSONObject headers = new JSONObject(headersJson == null ? "{}" : headersJson);
                for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                    String k = it.next();
                    // gzip entpackt HttpURLConnection nur selbst, wenn es den Kopf selbst setzt
                    String lk = k.toLowerCase();
                    if (lk.equals("accept-encoding") || lk.equals("host") || lk.equals("content-length")) continue;
                    c.setRequestProperty(k, headers.getString(k));
                }
                if (bodyBase64 != null) {
                    c.setDoOutput(true);
                    try (OutputStream o = c.getOutputStream()) {
                        o.write(Base64.decode(bodyBase64, Base64.DEFAULT));
                    }
                }
                int status = c.getResponseCode();
                JSONObject h = new JSONObject();
                for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                    if (e.getKey() == null) continue;
                    h.put(e.getKey().toLowerCase(), String.join(", ", e.getValue()));
                }
                js("__android.head(" + id + "," + status + "," + q(h.toString()) + "," + q(c.getURL().toString()) + ")");
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                if (in != null) {
                    try (InputStream s = in) {
                        byte[] buf = new byte[256 * 1024];
                        int n;
                        ByteArrayOutputStream chunk = new ByteArrayOutputStream();
                        while ((n = s.read(buf)) > 0) {
                            chunk.write(buf, 0, n);
                            if (chunk.size() >= 256 * 1024) {
                                js("__android.chunk(" + id + "," + q(Base64.encodeToString(chunk.toByteArray(), Base64.NO_WRAP)) + ")");
                                chunk.reset();
                            }
                        }
                        if (chunk.size() > 0) js("__android.chunk(" + id + "," + q(Base64.encodeToString(chunk.toByteArray(), Base64.NO_WRAP)) + ")");
                    }
                }
                js("__android.end(" + id + ",null)");
            } catch (Exception e) {
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                js("__android.end(" + id + "," + q("fetch failed: " + msg) + ")");
            } finally {
                running.remove(id);
                if (c != null) c.disconnect();
            }
        });
    }

    @JavascriptInterface
    public void fetchAbort(int id) {
        HttpURLConnection c = running.remove(id);
        if (c != null) pool.execute(c::disconnect);
    }

    // ---------- Anfragen mit eigener Oberfläche ----------

    private void answer(int id, boolean ok, String payload) {
        js("__android.answer(" + id + "," + ok + "," + q(payload) + ")");
    }

    @JavascriptInterface
    public void request(int id, String kind, String payload) {
        main.post(() -> {
            try {
                JSONObject p = new JSONObject(payload == null || payload.isEmpty() ? "{}" : payload);
                switch (kind) {
                    case "pickFile": {
                        pickId = id;
                        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        i.addCategory(Intent.CATEGORY_OPENABLE);
                        i.setType("*/*");
                        activity.startActivityForResult(i, PICK);
                        break;
                    }
                    case "share": {
                        String name = p.getString("name").replaceAll("[/\\\\:]", "-");
                        File dir = new File(activity.getCacheDir(), "share");
                        dir.mkdirs();
                        File f = new File(dir, name);
                        try (OutputStream o = new FileOutputStream(f)) {
                            o.write(Base64.decode(p.getString("data"), Base64.DEFAULT));
                        }
                        Uri uri = Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + Uri.encode(name));
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType(ShareProvider.typeOf(name));
                        send.putExtra(Intent.EXTRA_STREAM, uri);
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        activity.startActivity(Intent.createChooser(send, name));
                        answer(id, true, "true");
                        break;
                    }
                    case "openURL": {
                        String url = p.getString("url");
                        if (url.startsWith("https://") || url.startsWith("http://") || url.startsWith("mailto:") || url.startsWith("tel:"))
                            activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                        answer(id, true, "null");
                        break;
                    }
                    case "mail": {
                        JSONArray bcc = p.getJSONArray("bcc");
                        String[] list = new String[bcc.length()];
                        for (int i = 0; i < list.length; i++) list[i] = bcc.getString(i);
                        Intent mail = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"));
                        mail.putExtra(Intent.EXTRA_BCC, list);
                        activity.startActivity(mail);
                        answer(id, true, "true");
                        break;
                    }
                    default:
                        answer(id, false, "Auf Android noch nicht möglich.");
                }
            } catch (ActivityNotFoundException e) {
                answer(id, false, "Dafür ist auf diesem Gerät keine App installiert.");
            } catch (Exception e) {
                answer(id, false, e.getMessage() == null ? "Fehler" : e.getMessage());
            }
        });
    }

    void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != PICK || pickId < 0) return;
        int id = pickId;
        pickId = -1;
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
            answer(id, true, "null");
            return;
        }
        Uri uri = data.getData();
        pool.execute(() -> {
            try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[64 * 1024];
                int n;
                while (in != null && (n = in.read(buf)) > 0) out.write(buf, 0, n);
                String name = "datei";
                try (Cursor c = activity.getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                }
                JSONObject r = new JSONObject().put("name", name).put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                answer(id, true, r.toString());
            } catch (Exception e) {
                answer(id, false, "Die Datei ließ sich nicht lesen.");
            }
        });
    }
}
