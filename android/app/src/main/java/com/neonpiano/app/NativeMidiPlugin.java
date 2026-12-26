package com.neonpiano.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.midi.MidiDevice;
import android.media.midi.MidiDeviceInfo;
import android.media.midi.MidiManager;
import android.media.midi.MidiOutputPort;
import android.media.midi.MidiReceiver;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** android.media.midi 연동: USB 건반은 꽂는 즉시, 블루투스 LE 건반은 검색 후 연결한다. */
@CapacitorPlugin(
    name = "NativeMidi",
    permissions = {
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
    }
)
public class NativeMidiPlugin extends Plugin {

    /** BLE-MIDI 표준 서비스 */
    private static final ParcelUuid MIDI_SERVICE = ParcelUuid.fromString("03B80E5A-EDE8-4B33-A751-6CE34EC4C700");
    private static final long SCAN_MS = 12000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<Integer, MidiDevice> devices = new HashMap<>(); // 메인 스레드에서만 접근
    private MidiManager midi;
    private BluetoothLeScanner scanner;
    private boolean registered = false;
    private int found = 0;

    private final MidiManager.DeviceCallback deviceCallback = new MidiManager.DeviceCallback() {
        @Override
        public void onDeviceAdded(MidiDeviceInfo info) {
            open(info);
        }

        @Override
        public void onDeviceRemoved(MidiDeviceInfo info) {
            MidiDevice d = devices.remove(info.getId());
            if (d != null) close(d);
            notifyDevices();
        }
    };

    @Override
    public void load() {
        Context c = getContext();
        if (c.getPackageManager().hasSystemFeature(PackageManager.FEATURE_MIDI)) {
            midi = (MidiManager) c.getSystemService(Context.MIDI_SERVICE);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        main.post(() -> {
            if (midi != null && !registered) {
                registered = true;
                midi.registerDeviceCallback(deviceCallback, main);
                for (MidiDeviceInfo info : midi.getDevices()) open(info);
            }
            JSObject r = new JSObject();
            r.put("supported", midi != null);
            r.put("devices", describe());
            call.resolve(r);
        });
    }

    private void open(MidiDeviceInfo info) {
        // 건반 → 앱 방향의 포트(output)가 없는 장치는 무시
        if (info.getOutputPortCount() == 0 || devices.containsKey(info.getId())) return;
        midi.openDevice(info, this::attach, main);
    }

    /** 같은 장치가 두 경로(콜백/블루투스 연결)로 열려도 한 번만 붙인다 — 음이 두 번 나는 것 방지 */
    private void attach(MidiDevice device) {
        if (device == null) return;
        int id = device.getInfo().getId();
        if (devices.containsKey(id)) {
            close(device);
            return;
        }
        devices.put(id, device);
        for (int port = 0; port < device.getInfo().getOutputPortCount(); port++) {
            MidiOutputPort out = device.openOutputPort(port);
            if (out == null) continue;
            final int source = id * 16 + port;
            out.connect(new MidiReceiver() {
                @Override
                public void onSend(byte[] msg, int offset, int count, long timestamp) {
                    JSArray data = new JSArray();
                    boolean useful = false;
                    for (int i = offset; i < offset + count; i++) {
                        int b = msg[i] & 0xff;
                        if (b >= 0xf8) continue; // 클럭/액티브 센싱은 브리지로 넘기지 않는다
                        useful = true;
                        data.put(b);
                    }
                    if (!useful) return;
                    JSObject e = new JSObject();
                    e.put("device", source);
                    e.put("data", data);
                    e.put("age", timestamp > 0 ? (System.nanoTime() - timestamp) / 1e6 : 0);
                    notifyListeners("midi", e);
                }
            });
        }
        notifyDevices();
    }

    private void close(MidiDevice d) {
        try {
            d.close();
        } catch (Exception ignored) {
            // 이미 분리된 장치
        }
    }

    private static String nameOf(MidiDeviceInfo info) {
        Bundle p = info.getProperties();
        String name = p.getString(MidiDeviceInfo.PROPERTY_NAME);
        if (name == null || name.isEmpty()) name = p.getString(MidiDeviceInfo.PROPERTY_PRODUCT);
        return name == null || name.isEmpty() ? "MIDI 건반" : name;
    }

    private JSArray describe() {
        JSArray list = new JSArray();
        for (MidiDevice d : devices.values()) {
            MidiDeviceInfo info = d.getInfo();
            JSObject o = new JSObject();
            o.put("id", info.getId());
            o.put("name", nameOf(info));
            int t = info.getType();
            o.put("type", t == MidiDeviceInfo.TYPE_BLUETOOTH ? "bluetooth" : t == MidiDeviceInfo.TYPE_USB ? "usb" : "virtual");
            list.put(o);
        }
        return list;
    }

    private void notifyDevices() {
        JSObject e = new JSObject();
        e.put("devices", describe());
        notifyListeners("devices", e);
    }

    // ── 블루투스 LE

    private static String btAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "bluetooth" : "location";
    }

    @PluginMethod
    public void scanBluetooth(PluginCall call) {
        if (midi == null || !getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) {
            call.reject("이 기기는 블루투스 MIDI를 지원하지 않습니다.");
        } else if (getPermissionState(btAlias()) != PermissionState.GRANTED) {
            requestPermissionForAlias(btAlias(), call, "onPermission");
        } else {
            main.post(() -> startScan(call));
        }
    }

    @PermissionCallback
    private void onPermission(PluginCall call) {
        if (getPermissionState(btAlias()) == PermissionState.GRANTED) main.post(() -> startScan(call));
        else call.reject("블루투스 권한이 거부되었습니다. 휴대폰 설정 > 앱 > Neon Piano > 권한에서 허용해 주세요.");
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    private final Runnable scanTimeout = () -> endScan(
        found == 0 ? "블루투스 건반을 찾지 못했습니다. 건반의 블루투스 MIDI가 켜져 있고 다른 기기에 연결되어 있지 않은지 확인하세요." : null
    );

    private final ScanCallback scanCallback = new ScanCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onScanResult(int type, ScanResult result) {
            found++;
            String name = result.getScanRecord() != null ? result.getScanRecord().getDeviceName() : null;
            if (name == null) name = result.getDevice().getName();
            JSObject e = new JSObject();
            e.put("address", result.getDevice().getAddress());
            e.put("name", name == null ? "블루투스 MIDI 건반" : name);
            notifyListeners("bleDevice", e);
        }

        @Override
        public void onScanFailed(int code) {
            main.post(() -> endScan("블루투스 검색에 실패했습니다 (코드 " + code + ")."));
        }
    };

    @SuppressLint("MissingPermission")
    private void startScan(PluginCall call) {
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled() || a.getBluetoothLeScanner() == null) {
            call.reject("블루투스가 꺼져 있습니다. 켠 뒤 다시 검색하세요.");
            return;
        }
        stopScanner();
        found = 0;
        try {
            scanner = a.getBluetoothLeScanner();
            scanner.startScan(
                Collections.singletonList(new ScanFilter.Builder().setServiceUuid(MIDI_SERVICE).build()),
                new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),
                scanCallback
            );
        } catch (RuntimeException e) {
            scanner = null;
            call.reject("블루투스 검색을 시작하지 못했습니다: " + e.getMessage());
            return;
        }
        main.postDelayed(scanTimeout, SCAN_MS);
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    private void stopScanner() {
        main.removeCallbacks(scanTimeout);
        if (scanner == null) return;
        try {
            scanner.stopScan(scanCallback);
        } catch (RuntimeException ignored) {
            // 검색 도중 블루투스가 꺼진 경우
        }
        scanner = null;
    }

    private void endScan(String error) {
        stopScanner();
        JSObject e = new JSObject();
        if (error != null) e.put("error", error);
        notifyListeners("bleScanEnd", e);
    }

    @PluginMethod
    public void stopScan(PluginCall call) {
        main.post(() -> {
            stopScanner();
            call.resolve();
        });
    }

    @PluginMethod
    public void connectBluetooth(PluginCall call) {
        String address = call.getString("address", "");
        BluetoothAdapter a = adapter();
        if (midi == null || a == null || !BluetoothAdapter.checkBluetoothAddress(address)) {
            call.reject("블루투스 건반에 연결할 수 없습니다.");
            return;
        }
        BluetoothDevice target = a.getRemoteDevice(address);
        try {
            midi.openBluetoothDevice(
                target,
                (device) -> {
                    if (device == null) {
                        call.reject("건반에 연결하지 못했습니다. 건반을 껐다 켠 뒤 다시 시도하세요.");
                        return;
                    }
                    String name = nameOf(device.getInfo());
                    attach(device);
                    JSObject r = new JSObject();
                    r.put("name", name);
                    call.resolve(r);
                },
                main
            );
        } catch (RuntimeException e) {
            call.reject("건반에 연결하지 못했습니다: " + e.getMessage());
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopScanner();
        if (registered) midi.unregisterDeviceCallback(deviceCallback);
        registered = false;
        for (MidiDevice d : devices.values()) close(d);
        devices.clear();
    }
}
