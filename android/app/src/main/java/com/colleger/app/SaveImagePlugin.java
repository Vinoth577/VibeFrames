package com.colleger.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Saves an exported collage image directly into the device gallery
 * (Pictures/VibeFrames) so "Download collage" works without relying on the
 * share sheet. Uses MediaStore on Android 10+ (no permission needed) and the
 * legacy public Pictures directory with WRITE_EXTERNAL_STORAGE on Android 8-9.
 */
@CapacitorPlugin(
    name = "SaveImage",
    permissions = {
        @Permission(
            alias = "storage",
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
        )
    }
)
public class SaveImagePlugin extends Plugin {

    private static final String ALBUM = "VibeFrames";

    private static String safeName(String filename) {
        String cleaned = filename == null ? "" : filename.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (cleaned.isEmpty()) return "vibeframes-collage.jpg";
        return cleaned;
    }

    @PluginMethod
    public void saveImage(PluginCall call) {
        String filename = call.getString("filename");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "image/jpeg");
        if (filename == null || filename.trim().isEmpty() || data == null) {
            call.reject("filename and data are required");
            return;
        }

        if (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            getPermissionState("storage") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("storage", call, "storagePermissionCallback");
            return;
        }
        writeImage(call, safeName(filename), data, mimeType == null ? "image/jpeg" : mimeType);
    }

    @PermissionCallback
    private void storagePermissionCallback(PluginCall call) {
        if (getPermissionState("storage") != PermissionState.GRANTED) {
            call.reject("Storage permission is required to save the collage to your gallery");
            return;
        }
        String filename = call.getString("filename");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "image/jpeg");
        if (data == null) {
            call.reject("data is required");
            return;
        }
        writeImage(call, safeName(filename), data, mimeType == null ? "image/jpeg" : mimeType);
    }

    private void writeImage(PluginCall call, String filename, String data, String mimeType) {
        byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid image data", e);
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                saveWithMediaStore(call, filename, bytes, mimeType);
            } else {
                saveLegacy(call, filename, bytes, mimeType);
            }
        } catch (Exception e) {
            call.reject("Could not save image: " + e.getMessage(), e);
        }
    }

    private void saveWithMediaStore(PluginCall call, String filename, byte[] bytes, String mimeType) throws Exception {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, filename);
        values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + ALBUM);
        values.put(MediaStore.Images.Media.IS_PENDING, 1);

        Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        Uri item = resolver.insert(collection, values);
        if (item == null) {
            throw new IllegalStateException("MediaStore insert failed");
        }
        try (OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) throw new IllegalStateException("Could not open output stream");
            out.write(bytes);
            out.flush();
        } catch (Exception e) {
            try {
                resolver.delete(item, null, null);
            } catch (Exception ignored) {}
            throw e;
        }

        values.clear();
        values.put(MediaStore.Images.Media.IS_PENDING, 0);
        resolver.update(item, values, null, null);

        JSObject result = new JSObject();
        result.put("uri", item.toString());
        result.put("path", Environment.DIRECTORY_PICTURES + "/" + ALBUM + "/" + filename);
        call.resolve(result);
    }

    @SuppressWarnings("deprecation")
    private void saveLegacy(PluginCall call, String filename, byte[] bytes, String mimeType) throws Exception {
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), ALBUM);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IllegalStateException("Could not create Pictures/" + ALBUM);
        }
        File file = new File(dir, filename);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
            out.flush();
        }
        MediaScannerConnection.scanFile(
            getContext(),
            new String[] { file.getAbsolutePath() },
            new String[] { mimeType },
            null
        );

        JSObject result = new JSObject();
        result.put("uri", Uri.fromFile(file).toString());
        result.put("path", Environment.DIRECTORY_PICTURES + "/" + ALBUM + "/" + filename);
        call.resolve(result);
    }
}
