package com.neonpiano.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 녹화 영상을 조각 단위로 받아 갤러리(Movies/NeonPiano)에 저장한다 */
@CapacitorPlugin(name = "VideoSaver", permissions = { @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) })
public class VideoSaverPlugin extends Plugin {

    private static final String FOLDER = "NeonPiano";
    private final ExecutorService io = Executors.newSingleThreadExecutor(); // 아래 상태는 이 스레드에서만 바꾼다
    private Uri writing;
    private OutputStream out;
    private volatile Uri saved;
    private volatile String savedMime = "video/*";
    private String mime;

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    @PluginMethod
    public void begin(PluginCall call) {
        // Android 10부터는 자기 앱이 만든 영상에 저장 권한이 필요 없다
        if (Build.VERSION.SDK_INT < 29 && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "storageResult");
            return;
        }
        create(call);
    }

    @PermissionCallback
    private void storageResult(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) create(call);
        else call.reject("영상을 저장하려면 저장 공간 권한이 필요합니다.");
    }

    @SuppressWarnings("deprecation")
    private void create(PluginCall call) {
        String name = call.getString("name", "NeonPiano.mp4");
        String type = call.getString("mime", "video/mp4");
        io.execute(() -> {
            try {
                discard();
                ContentValues v = new ContentValues();
                v.put(MediaStore.Video.Media.DISPLAY_NAME, name);
                v.put(MediaStore.Video.Media.MIME_TYPE, type);
                if (Build.VERSION.SDK_INT >= 29) {
                    v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/" + FOLDER);
                    v.put(MediaStore.Video.Media.IS_PENDING, 1);
                } else {
                    File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), FOLDER);
                    if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("저장 폴더를 만들지 못했습니다.");
                    v.put(MediaStore.Video.Media.DATA, new File(dir, name).getPath());
                }
                mime = type;
                writing = resolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
                if (writing == null) throw new IOException("갤러리에 파일을 만들지 못했습니다.");
                out = resolver().openOutputStream(writing);
                if (out == null) throw new IOException("갤러리에 파일을 만들지 못했습니다.");
                call.resolve();
            } catch (Exception e) {
                discard();
                call.reject(e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        String data = call.getString("data", "");
        io.execute(() -> {
            try {
                if (out == null) throw new IOException("녹화 파일이 열려 있지 않습니다.");
                out.write(Base64.decode(data, Base64.DEFAULT));
                call.resolve();
            } catch (Exception e) {
                call.reject("저장 공간이 부족하거나 파일에 쓸 수 없습니다.", e);
            }
        });
    }

    @PluginMethod
    public void end(PluginCall call) {
        io.execute(() -> {
            try {
                if (out == null) throw new IOException("녹화 파일이 열려 있지 않습니다.");
                out.close();
                out = null;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Video.Media.IS_PENDING, 0);
                    resolver().update(writing, v, null, null);
                }
                saved = writing;
                savedMime = mime;
                writing = null;
                call.resolve();
            } catch (Exception e) {
                discard();
                call.reject(e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void abort(PluginCall call) {
        io.execute(() -> {
            discard();
            call.resolve();
        });
    }

    /** 끝맺지 못한 파일은 지운다 */
    private void discard() {
        try {
            if (out != null) out.close();
        } catch (IOException ignored) {
            // 어차피 지울 파일
        }
        out = null;
        if (writing != null) resolver().delete(writing, null, null);
        writing = null;
    }

    @PluginMethod
    public void view(PluginCall call) {
        open(call, new Intent(Intent.ACTION_VIEW).setDataAndType(saved, savedMime));
    }

    @PluginMethod
    public void share(PluginCall call) {
        Intent send = new Intent(Intent.ACTION_SEND).setType(savedMime).putExtra(Intent.EXTRA_STREAM, saved);
        send.setClipData(android.content.ClipData.newRawUri(null, saved));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        open(call, Intent.createChooser(send, null));
    }

    private void open(PluginCall call, Intent i) {
        if (saved == null) {
            call.reject("저장된 녹화가 없습니다.");
            return;
        }
        try {
            getActivity().startActivity(i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            call.resolve();
        } catch (Exception e) {
            call.reject("영상을 열 수 있는 앱이 없습니다. 갤러리에서 확인해 주세요.", e);
        }
    }

    @Override
    protected void handleOnDestroy() {
        io.execute(this::discard);
        io.shutdown();
    }
}
