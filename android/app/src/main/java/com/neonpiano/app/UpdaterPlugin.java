package com.neonpiano.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** GitHub 릴리스의 새 APK를 내려받아 검증한 뒤 안드로이드 설치 화면을 연다 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private static final String SOURCE = "https://github.com/jkyou1127-ship-it/piano_redeam/releases/download/";
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private File apk() {
        return new File(new File(getContext().getCacheDir(), "update"), "NeonPiano.apk");
    }

    @SuppressWarnings("deprecation")
    private static long code(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }

    /** 내려받아 둔 APK의 버전. 없거나 다른 앱이면 0 */
    private long downloaded() {
        File f = apk();
        if (!f.exists()) return 0;
        PackageInfo p = getContext().getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
        return p != null && getContext().getPackageName().equals(p.packageName) ? code(p) : 0;
    }

    @PluginMethod
    public void info(PluginCall call) {
        io.execute(() -> {
            try {
                PackageInfo me = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                long have = downloaded();
                if (have <= code(me)) {
                    apk().delete(); // 이미 설치된 버전의 파일은 자리만 차지한다
                    have = 0;
                }
                JSObject r = new JSObject();
                r.put("versionCode", code(me));
                r.put("versionName", me.versionName);
                r.put("downloaded", have);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("앱 버전을 확인하지 못했습니다.", e);
            }
        });
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        String sha256 = call.getString("sha256", "");
        long version = call.getInt("versionCode", 0);
        if (!url.startsWith(SOURCE) || sha256.length() != 64) {
            call.reject("업데이트 주소가 올바르지 않습니다.");
            return;
        }
        io.execute(() -> {
            File out = apk();
            File part = new File(out.getPath() + ".part");
            try {
                out.getParentFile().mkdirs();
                fetch(url, part, sha256);
                out.delete();
                if (!part.renameTo(out)) throw new IOException("저장 공간에 파일을 쓰지 못했습니다.");
                if (downloaded() != version) {
                    out.delete();
                    throw new IOException("내려받은 파일이 이 앱의 새 버전이 아닙니다.");
                }
                call.resolve();
            } catch (Exception e) {
                part.delete();
                call.reject("업데이트를 내려받지 못했습니다: " + e.getMessage(), e);
            }
        });
    }

    private void fetch(String url, File to, String sha256) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("서버 응답 " + c.getResponseCode());
            long total = c.getContentLengthLong();
            long done = 0;
            int shown = -1;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(to)) {
                byte[] buf = new byte[1 << 16];
                for (int n; (n = in.read(buf)) > 0; ) {
                    os.write(buf, 0, n);
                    md.update(buf, 0, n);
                    done += n;
                    int pct = total > 0 ? (int) (done * 100 / total) : 0;
                    if (pct != shown) {
                        shown = pct;
                        JSObject e = new JSObject();
                        e.put("p", pct / 100.0);
                        notifyListeners("progress", e);
                    }
                }
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : md.digest()) hex.append(String.format("%02x", b));
            if (!hex.toString().equals(sha256)) throw new IOException("파일이 손상되었습니다. 다시 시도해 주세요.");
        } finally {
            c.disconnect();
        }
    }

    @PluginMethod
    public void install(PluginCall call) {
        try {
            if (!apk().exists()) {
                call.reject("내려받은 업데이트가 없습니다. 다시 확인해 주세요.");
                return;
            }
            // 처음 한 번은 '이 출처 허용'을 켜야 한다. 켜고 돌아와 다시 누르면 설치된다
            if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
                call.resolve();
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk());
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("설치 화면을 열지 못했습니다: " + e.getMessage(), e);
        }
    }

    @Override
    protected void handleOnDestroy() {
        io.shutdownNow();
    }
}
