package com.srikakulam.police.tracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import org.eclipse.paho.client.mqttv3.IMqttDeliveryToken;
import org.eclipse.paho.client.mqttv3.MqttCallback;
import org.eclipse.paho.client.mqttv3.MqttClient;
import org.eclipse.paho.client.mqttv3.MqttConnectOptions;
import org.eclipse.paho.client.mqttv3.MqttMessage;
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence;
import org.json.JSONObject;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class LocationTrackingService extends Service implements LocationListener {

    private static final String TAG = "PoliceLocationService";
    private static final String CHANNEL_ID = "skl_police_duty_channel";
    private static final int NOTIFICATION_ID = 1001;

    public static final String ACTION_START = "ACTION_START";
    public static final String ACTION_STOP = "ACTION_STOP";

    public static final String EXTRA_UNIT_ID = "EXTRA_UNIT_ID";
    public static final String EXTRA_CATEGORY = "EXTRA_CATEGORY";
    public static final String EXTRA_MANDAL = "EXTRA_MANDAL";
    public static final String EXTRA_UNIT_NAME = "EXTRA_UNIT_NAME";
    public static final String EXTRA_OFFICER = "EXTRA_OFFICER";
    public static final String EXTRA_PHONE = "EXTRA_PHONE";
    public static final String EXTRA_ROOM = "EXTRA_ROOM";

    public static boolean isRunning = false;

    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;
    private MqttClient mqttClient;
    private final Object mqttLock = new Object();
    private ScheduledExecutorService heartbeatExecutor;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private String unitId = "";
    private String category = "";
    private String mandal = "";
    private String unitName = "";
    private String officer = "";
    private String phone = "";
    private String roomCode = "SrikakulamPolice";

    private double lastLat = 0;
    private double lastLng = 0;
    private float lastAccuracy = 10f;
    private float lastBearing = 0f;
    private long lastGpsFixTime = 0;
    private float lastGpsAccuracy = 999f;
    private double totalDistanceMeters = 0;
    private int updatesSent = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();

        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);

        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SrikakulamPolice::TrackingLock");
            wakeLock.acquire(24 * 60 * 60 * 1000L); // 24 hours max
        }

        initMqtt();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "శ్రీకాకుళం పోలీస్ ఎన్నికల బందోబస్తు",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("నిరంతర బ్యాక్‌గ్రౌండ్ లొకేషన్ ట్రాకింగ్");
            channel.setShowBadge(true);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void initMqtt() {
        new Thread(() -> {
            synchronized (mqttLock) {
                try {
                    if (mqttClient != null && mqttClient.isConnected()) {
                        return;
                    }
                    String broker = "tcp://broker.emqx.io:1883";
                    String clientId = "skl_native_" + (unitId != null && !unitId.isEmpty() ? unitId : "unit") + "_" + System.currentTimeMillis();
                    mqttClient = new MqttClient(broker, clientId, new MemoryPersistence());
                    mqttClient.setCallback(new MqttCallback() {
                        @Override
                        public void connectionLost(Throwable cause) {
                            Log.w(TAG, "MQTT Connection lost, reconnecting in 3s...", cause);
                            mainHandler.postDelayed(LocationTrackingService.this::reconnectMqtt, 3000);
                        }

                        @Override
                        public void messageArrived(String topic, MqttMessage message) {
                            try {
                                String str = new String(message.getPayload(), "UTF-8");
                                JSONObject json = new JSONObject(str);
                                String action = json.optString("action", "");
                                String targetUnitId = json.optString("unitId", "");
                                String targetPhone = json.optString("phone", "");
                                boolean matchUnit = (unitId != null && !unitId.isEmpty() && (unitId.equalsIgnoreCase(targetUnitId) || targetUnitId.toLowerCase().contains(unitId.toLowerCase())));
                                boolean matchPhone = (phone != null && !phone.isEmpty() && targetPhone != null && !targetPhone.isEmpty() && phone.replaceAll("\\D", "").endsWith(targetPhone.replaceAll("\\D", "")));

                                if ("clear_all".equals(action) || ("clear_unit".equals(action) && (matchUnit || matchPhone))) {
                                    Log.i(TAG, "Control command force stop received: " + action);
                                    stopTracking();
                                    stopSelf();
                                }
                            } catch (Exception ignored) {}
                        }

                        @Override
                        public void deliveryComplete(IMqttDeliveryToken token) {}
                    });

                    MqttConnectOptions options = new MqttConnectOptions();
                    options.setCleanSession(true);
                    options.setConnectionTimeout(12);
                    options.setKeepAliveInterval(25);
                    options.setAutomaticReconnect(true);
                    mqttClient.connect(options);
                    Log.d(TAG, "Native MQTT Connected successfully!");

                    String commandTopic = "srikakulam_police_tracker/" + roomCode + "/control_command";
                    mqttClient.subscribe(commandTopic, 1);

                    // Flush latest fix immediately once MQTT finishes connecting
                    if (isRunning && lastLat != 0 && lastLng != 0) {
                        publishLocation(lastLat, lastLng, 0.0f, lastAccuracy > 0 ? lastAccuracy : 15.0f, lastBearing, false);
                    }
                } catch (Exception e) {
                    Log.e(TAG, "MQTT Connection error: " + e.getMessage());
                }
            }
        }).start();
    }

    private void reconnectMqtt() {
        if (!isRunning) return;
        new Thread(() -> {
            synchronized (mqttLock) {
                try {
                    if (mqttClient == null || !mqttClient.isConnected()) {
                        initMqtt();
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Reconnect failed: " + e.getMessage());
                }
            }
        }).start();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_STOP.equals(action)) {
                stopTracking();
                stopSelf();
                return START_NOT_STICKY;
            }

            if (ACTION_START.equals(action)) {
                unitId = intent.getStringExtra(EXTRA_UNIT_ID);
                category = intent.getStringExtra(EXTRA_CATEGORY);
                mandal = intent.getStringExtra(EXTRA_MANDAL);
                unitName = intent.getStringExtra(EXTRA_UNIT_NAME);
                officer = intent.getStringExtra(EXTRA_OFFICER);
                phone = intent.getStringExtra(EXTRA_PHONE);
                String room = intent.getStringExtra(EXTRA_ROOM);
                if (room != null && !room.isEmpty()) roomCode = room;

                saveState();
            }
        }

        if (unitId == null || unitId.isEmpty()) {
            loadSavedState();
        }

        startForeground(NOTIFICATION_ID, buildNotification("సిద్ధంగా ఉంది..."));
        startGpsUpdates();
        startHeartbeat();
        isRunning = true;

        return START_STICKY;
    }

    private void saveState() {
        SharedPreferences sp = getSharedPreferences("skl_police_state", MODE_PRIVATE);
        sp.edit()
                .putString("unitId", unitId)
                .putString("category", category)
                .putString("mandal", mandal)
                .putString("unitName", unitName)
                .putString("officer", officer)
                .putString("phone", phone)
                .putString("roomCode", roomCode)
                .apply();
    }

    private void loadSavedState() {
        SharedPreferences sp = getSharedPreferences("skl_police_state", MODE_PRIVATE);
        unitId = sp.getString("unitId", "RM_Default");
        category = sp.getString("category", "Route Mobiles");
        mandal = sp.getString("mandal", "Srikakulam");
        unitName = sp.getString("unitName", "Party");
        officer = sp.getString("officer", "Police Officer");
        phone = sp.getString("phone", "");
        roomCode = sp.getString("roomCode", "SrikakulamPolice");
    }

    private Notification buildNotification(String statusText) {
        Intent openAppIntent = new Intent(this, MainActivity.class);
        PendingIntent pendingOpen = PendingIntent.getActivity(
                this, 0, openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        Intent stopIntent = new Intent(this, LocationTrackingService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent pendingStop = PendingIntent.getService(
                this, 1, stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        String title = "🚨 " + mandal + " - " + unitName;
        String content = (officer != null && !officer.isEmpty() ? officer + " • " : "") + statusText;

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(content)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentIntent(pendingOpen)
                .addAction(R.drawable.ic_notification, "ఆపండి (Stop)", pendingStop)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .build();
    }

    private void startGpsUpdates() {
        try {
            if (locationManager != null) {
                // 0. Immediately seed from fresh LastKnownLocation (GPS / Network) so stationary/indoor officers appear within 1 second
                Location bestLast = null;
                long now = System.currentTimeMillis();
                String[] providers = new String[]{
                        LocationManager.GPS_PROVIDER,
                        LocationManager.NETWORK_PROVIDER,
                        LocationManager.PASSIVE_PROVIDER
                };
                for (String p : providers) {
                    try {
                        Location loc = locationManager.getLastKnownLocation(p);
                        if (loc != null && loc.getLatitude() != 0 && loc.getLongitude() != 0) {
                            long ageMs = Math.abs(now - loc.getTime());
                            float acc = loc.getAccuracy();
                            if (ageMs <= 30 * 60 * 1000L && acc > 0 && acc <= 2500.0f) {
                                if (bestLast == null || acc < bestLast.getAccuracy() || loc.getTime() > bestLast.getTime() + 30000L) {
                                    bestLast = loc;
                                }
                            }
                        }
                    } catch (Exception ignored) {}
                }
                if (bestLast != null) {
                    onLocationChanged(bestLast);
                }

                // 1. High precision satellite GPS (minDistance = 0f so stationary officers also receive fixes)
                if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                    locationManager.requestLocationUpdates(
                            LocationManager.GPS_PROVIDER,
                            1500L,
                            0f,
                            this
                    );
                }
                // 2. Network/Wi-Fi assisted provider (crucial for polling stations indoors & under roofs)
                if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                    locationManager.requestLocationUpdates(
                            LocationManager.NETWORK_PROVIDER,
                            3000L,
                            0f,
                            this
                    );
                }
            }
        } catch (SecurityException e) {
            Log.e(TAG, "Location permission missing: " + e.getMessage());
        }
    }

    private void startHeartbeat() {
        stopHeartbeat();
        heartbeatExecutor = Executors.newSingleThreadScheduledExecutor();
        heartbeatExecutor.scheduleWithFixedDelay(() -> {
            try {
                if (isRunning && lastLat != 0 && lastLng != 0) {
                    publishLocation(lastLat, lastLng, 0.0f, lastAccuracy > 0 ? lastAccuracy : 15.0f, lastBearing, false);
                }
            } catch (Exception ignored) {}
        }, 10, 10, TimeUnit.SECONDS);
    }

    private void stopHeartbeat() {
        if (heartbeatExecutor != null && !heartbeatExecutor.isShutdown()) {
            try {
                heartbeatExecutor.shutdownNow();
            } catch (Exception ignored) {}
            heartbeatExecutor = null;
        }
    }

    @Override
    public void onLocationChanged(Location location) {
        if (location == null) return;

        double lat = location.getLatitude();
        double lng = location.getLongitude();
        float speed = location.getSpeed();
        float accuracy = location.getAccuracy();
        String provider = location.getProvider();

        // SMART ACCURACY FILTER:
        // Accept initial indoor/office fixes up to 2500m when no fix exists yet so officer appears immediately.
        // Once a sharp GPS fix (<= 60m) is locked, ignore coarse (> 120m) readings.
        if (accuracy <= 0 || accuracy > 2500.0f) {
            Log.w(TAG, "Dropped inaccurate fix: provider=" + provider + ", accuracy=" + accuracy);
            return;
        }

        long now = System.currentTimeMillis();
        if (lastLat != 0 && lastLng != 0 && accuracy > 120.0f && lastGpsAccuracy <= 60.0f && (now - lastGpsFixTime) < 60000) {
            return;
        }
        if (LocationManager.NETWORK_PROVIDER.equals(provider)) {
            // If GPS delivered a high-precision fix recently (< 15s ago) with <= 40m accuracy, prefer GPS
            if ((now - lastGpsFixTime) < 15000 && lastGpsAccuracy <= 40.0f) {
                return;
            }
        } else {
            lastGpsFixTime = now;
            lastGpsAccuracy = accuracy;
        }

        float bearing = location.hasBearing() ? location.getBearing() : 0.0f;
        boolean isMoving = false;
        float stepDist = 0.0f;
        if (lastLat != 0 && lastLng != 0) {
            float[] results = new float[2];
            Location.distanceBetween(lastLat, lastLng, lat, lng, results);
            stepDist = results[0];
            if (!location.hasBearing() && results.length > 1) {
                bearing = (results[1] + 360.0f) % 360.0f;
            }
            // Ultra-responsive movement detection: >= 1.2m or (speed >= 0.25 m/s & >= 0.8m)
            if (stepDist >= 1.2f || (speed >= 0.25f && stepDist >= 0.8f)) {
                totalDistanceMeters += stepDist;
                lastLat = lat;
                lastLng = lng;
                isMoving = true;
            }
        } else {
            lastLat = lat;
            lastLng = lng;
        }
        lastAccuracy = accuracy;
        lastBearing = bearing;
        updatesSent++;

        float effectiveSpeed = isMoving ? (speed > 0 ? speed : (stepDist / 1.5f)) : 0;
        int kmh = isMoving ? Math.max(1, Math.round(effectiveSpeed * 3.6f)) : 0;
        String distStr = totalDistanceMeters >= 1000
                ? String.format("%.2f km", totalDistanceMeters / 1000f)
                : Math.round(totalDistanceMeters) + " m";

        String updateInfo = (isMoving ? kmh + " km/h (Moving)" : "Steady on Duty") + " • " + distStr + " • Updates: " + updatesSent;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, buildNotification(updateInfo));
        }

        publishLocation(lat, lng, effectiveSpeed, accuracy, bearing, isMoving);
    }

    private void publishLocation(double lat, double lng, float speed, float accuracy, float bearing, boolean isMoving) {
        new Thread(() -> {
            synchronized (mqttLock) {
                try {
                    if (mqttClient == null || !mqttClient.isConnected()) {
                        initMqtt();
                        Thread.sleep(800);
                    }

                    if (mqttClient != null && mqttClient.isConnected()) {
                        JSONObject json = new JSONObject();
                        json.put("type", "location");
                        json.put("userId", "native_" + unitId);
                        json.put("unitId", unitId);
                        json.put("category", category);
                        json.put("mandal", mandal);
                        json.put("unitName", unitName);
                        json.put("officer", officer);
                        json.put("phone", phone);
                        json.put("lat", lat);
                        json.put("lng", lng);
                        json.put("speed", speed);
                        json.put("accuracy", accuracy);
                        json.put("bearing", Math.round(bearing));
                        json.put("isMoving", isMoving);
                        json.put("distanceTraveled", Math.round(totalDistanceMeters));
                        json.put("updatesCount", updatesSent);
                        json.put("lastUpdated", System.currentTimeMillis());
                        json.put("status", "live");

                        byte[] payload = json.toString().getBytes("UTF-8");

                        // Retained unit topic
                        String unitTopic = "srikakulam_police_tracker/" + roomCode + "/officer/" + unitId;
                        MqttMessage msgRetained = new MqttMessage(payload);
                        msgRetained.setQos(1);
                        msgRetained.setRetained(true);
                        mqttClient.publish(unitTopic, msgRetained);

                        // General broadcast topic
                        String generalTopic = "srikakulam_police_tracker/" + roomCode + "/locations";
                        MqttMessage msgGeneral = new MqttMessage(payload);
                        msgGeneral.setQos(0);
                        mqttClient.publish(generalTopic, msgGeneral);
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Failed to publish native MQTT: " + e.getMessage());
                }
            }
        }).start();
    }

    private void stopTracking() {
        isRunning = false;
        stopHeartbeat();
        try {
            if (locationManager != null) {
                locationManager.removeUpdates(this);
            }
        } catch (Exception ignored) {}

        new Thread(() -> {
            synchronized (mqttLock) {
                try {
                    if (mqttClient != null && mqttClient.isConnected()) {
                        JSONObject json = new JSONObject();
                        json.put("type", "location");
                        json.put("unitId", unitId);
                        json.put("status", "stopped");
                        json.put("lastUpdated", System.currentTimeMillis());

                        String unitTopic = "srikakulam_police_tracker/" + roomCode + "/officer/" + unitId;
                        // Purge retained message on broker
                        MqttMessage emptyMsg = new MqttMessage(new byte[0]);
                        emptyMsg.setQos(1);
                        emptyMsg.setRetained(true);
                        mqttClient.publish(unitTopic, emptyMsg);

                        MqttMessage msg = new MqttMessage(json.toString().getBytes("UTF-8"));
                        msg.setQos(0);
                        mqttClient.publish(unitTopic, msg);
                        mqttClient.disconnect();
                    }
                } catch (Exception ignored) {}
            }
        }).start();

        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }

        stopForeground(true);
    }

    @Override
    public void onDestroy() {
        stopTracking();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {}
}
