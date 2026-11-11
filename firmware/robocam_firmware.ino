#include <WiFi.h>
#include <WebServer.h>
#include <Preferences.h>
#include <esp_wifi.h>
#include <ESP32Servo.h>

// ============================================================
//  CORS CONFIGURATION
//  For production deployment on Vercel, set your specific frontend domain:
//  e.g., const char* ALLOWED_ORIGIN = "https://robocam.vercel.app";
//  Use "*" to allow any origin during testing or development.
// ============================================================
const char* ALLOWED_ORIGIN = "*";

// ============================================================
//  PIN & SERVO CONFIGURATION
// ============================================================
#define SERVO_PIN 2

// ============================================================
//  LIMIT SWITCHES (NC wiring to GND, internal pull-up enabled)
// ============================================================
#define LIMIT_SWITCH_LEFT  0   // GPIO0 – left limit
#define LIMIT_SWITCH_RIGHT 1   // GPIO1 – right limit

// --- NC wiring: C -> GND, NC pin -> GPIO ---
// Not pressed (normal): pin is connected to GND -> reads LOW
// Pressed (triggered):  switch opens, internal pull-up pulls pin -> reads HIGH
#define LEFT_LIMIT_TRIGGERED  (digitalRead(LIMIT_SWITCH_LEFT) == HIGH)
#define RIGHT_LIMIT_TRIGGERED (digitalRead(LIMIT_SWITCH_RIGHT) == HIGH)

// ============================================================
//  WIFI PROVISIONING & STATE TRACKING
// ============================================================
const char* ap_ssid = "RoboCam_Setup";
const char* ap_password = NULL; // Open, unencrypted configuration network
const int ap_channel = 6;

WebServer server(80);
Preferences preferences;
bool isApModeActive = false;

// Non-blocking reconnection tracking
unsigned long lastReconnectAttempt = 0;
const unsigned long RECONNECT_INTERVAL_MS = 5000;

Servo myServo;

// ============================================================
//  POSITION TRACKING & STEP CONTROL
// ============================================================
int stepPosition = 0;       // current position in steps (0 = neutral)
int startStep = 0;          // stored Start position (in steps)
int endStep = 0;            // stored End position (in steps)
int currentSpeed = 50;      // current speed value (10..100) – always up‑to‑date

// ============================================================
//  PROVISIONING UI (Embedded Lightweight HTML Portal)
// ============================================================
const char PROVISION_UI[] PROGMEM = R"rawhtml(
<!DOCTYPE html>
<html>
<head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>RoboCam Setup</title>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0a0a0c; color: #f3f4f6; margin: 0; padding: 20px; display: flex; justify-content: center; align-items: center; min-height: 100vh; box-sizing: border-box; }
        .card { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1); border-radius: 20px; padding: 25px; width: 100%; max-width: 400px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); backdrop-filter: blur(10px); }
        h2 { margin-top: 0; color: #3b82f6; font-size: 24px; font-weight: 700; }
        p { color: rgba(255,255,255,0.6); font-size: 14px; line-height: 1.5; }
        label { display: block; margin-bottom: 8px; font-size: 12px; font-weight: 600; text-transform: uppercase; color: rgba(255,255,255,0.4); }
        select, input[type="password"], input[type="text"] { width: 100%; padding: 12px; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.15); border-radius: 10px; color: #fff; font-size: 15px; margin-bottom: 20px; box-sizing: border-box; outline: none; transition: border 0.2s; }
        select:focus, input:focus { border-color: #3b82f6; }
        select option { background: #141416; color: #fff; }
        .btn { width: 100%; padding: 14px; background: #3b82f6; border: none; border-radius: 12px; color: #fff; font-size: 16px; font-weight: 600; cursor: pointer; transition: background 0.2s, transform 0.1s; }
        .btn:active { background: #2563eb; transform: scale(0.98); }
        .btn:disabled { background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.3); cursor: not-allowed; }
        .status { font-size: 13px; padding: 10px; border-radius: 8px; margin-bottom: 15px; display: none; }
        .info-msg { background: rgba(59,130,246,0.1); border: 1px solid rgba(59,130,246,0.2); color: #93c5fd; display: block; }
        .success-msg { background: rgba(34,197,94,0.1); border: 1px solid rgba(34,197,94,0.2); color: #4ade80; }
        .spinner { display: inline-block; width: 12px; height: 12px; border: 2px solid rgba(255,255,255,0.3); border-radius: 50%; border-top-color: #fff; animation: spin 0.8s linear infinite; margin-right: 8px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .instruction { background: rgba(255,255,255,0.05); border-radius: 12px; padding: 12px 16px; margin: 16px 0; font-size: 13px; color: rgba(255,255,255,0.7); border-left: 3px solid #3b82f6; }
        .instruction code { background: rgba(0,0,0,0.3); padding: 2px 8px; border-radius: 6px; font-size: 12px; color: #93c5fd; }
    </style>
</head>
<body>
    <div class="card" id="setupCard">
        <h2>RoboCam Setup</h2>
        <div id="statusBox" class="status info-msg"><span class="spinner"></span>Scanning for networks...</div>
        <form id="wifiForm" onsubmit="submitCredentials(event)">
            <label for="ssid">Select Network</label>
            <select id="ssid" onchange="toggleManualInput()" disabled>
                <option value="">-- Choose network --</option>
            </select>
            <div id="manualSsidContainer" style="display:none;">
                <label for="manualSsid">Network Name (SSID)</label>
                <input type="text" id="manualSsid" placeholder="Enter custom Wi-Fi name">
            </div>
            <label for="password">Wi-Fi Password</label>
            <input type="password" id="password" placeholder="Enter network password" required>
            <button type="submit" id="submitBtn" class="btn" disabled>Save & Connect</button>
        </form>
        <div id="successMsg" style="display:none;">
            <div class="instruction">
                <strong>✅ Credentials saved!</strong><br>
                <span style="font-size: 13px;">RoboCam is now restarting and will join your home Wi‑Fi.</span>
            </div>
            <div class="instruction">
                <strong>Next steps:</strong><br>
                1. Disconnect from <b>RoboCam_Setup</b> Wi‑Fi.<br>
                2. Connect your computer/phone to your <b>home Wi‑Fi</b>.<br>
                3. Open your RoboCam app on Vercel or local dev server.
            </div>
        </div>
    </div>

    <script>
        window.addEventListener('DOMContentLoaded', () => {
            fetch('/scan')
                .then(res => res.json())
                .then(data => {
                    const select = document.getElementById('ssid');
                    const statusBox = document.getElementById('statusBox');
                    Object.keys(data).forEach(network => {
                        if(network.trim() !== "") {
                            const opt = document.createElement('option');
                            opt.value = network;
                            opt.innerText = network;
                            select.appendChild(opt);
                        }
                    });
                    const manualOpt = document.createElement('option');
                    manualOpt.value = "__MANUAL__";
                    manualOpt.innerText = "[ Enter Hidden/Custom SSID ]";
                    select.appendChild(manualOpt);
                    select.disabled = false;
                    document.getElementById('submitBtn').disabled = false;
                    statusBox.style.display = 'none';
                })
                .catch(() => {
                    const statusBox = document.getElementById('statusBox');
                    statusBox.innerText = "❌ Scan failed. Refresh page to try again.";
                    statusBox.className = "status";
                    statusBox.style.color = "#f87171";
                    statusBox.style.background = "rgba(239,68,68,0.1)";
                    statusBox.style.border = "1px solid rgba(239,68,68,0.2)";
                });
        });

        function toggleManualInput() {
            const select = document.getElementById('ssid');
            const container = document.getElementById('manualSsidContainer');
            if (select.value === "__MANUAL__") {
                container.style.display = "block";
                document.getElementById('manualSsid').required = true;
            } else {
                container.style.display = "none";
                document.getElementById('manualSsid').required = false;
            }
        }

        function submitCredentials(e) {
            e.preventDefault();
            const select = document.getElementById('ssid');
            const password = document.getElementById('password').value;
            const statusBox = document.getElementById('statusBox');
            const submitBtn = document.getElementById('submitBtn');

            let ssid = select.value;
            if (ssid === "__MANUAL__") {
                ssid = document.getElementById('manualSsid').value;
            }
            if (!ssid) {
                alert("Please select or enter a valid Wi-Fi network");
                return;
            }

            submitBtn.disabled = true;
            statusBox.innerHTML = '<span class="spinner"></span>Saving credentials to RoboCam memory...';
            statusBox.className = "status info-msg";
            statusBox.style.display = "block";

            fetch('/connect', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `ssid=${encodeURIComponent(ssid)}&password=${encodeURIComponent(password)}`
            })
            .then(res => res.json())
            .then(data => {
                document.getElementById('wifiForm').style.display = 'none';
                document.getElementById('successMsg').style.display = 'block';
                document.getElementById('statusBox').style.display = 'none';
            })
            .catch(err => {
                submitBtn.disabled = false;
                statusBox.innerText = "❌ Failed to submit configuration parameters. Retry.";
                statusBox.style.color = "#f87171";
            });
        }
    </script>
</body>
</html>
)rawhtml";

// ============================================================
//  CORS & HTTP UTILITIES
// ============================================================
void addCorsHeaders() {
  String origin = ALLOWED_ORIGIN;
  // If a specific origin is set, or if matching incoming request Origin header
  if (server.hasHeader("Origin")) {
    String reqOrigin = server.header("Origin");
    if (String(ALLOWED_ORIGIN) == "*" || reqOrigin == ALLOWED_ORIGIN) {
      origin = reqOrigin;
    }
  }

  server.sendHeader("Access-Control-Allow-Origin", origin);
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, X-Requested-With, Cache-Control");
  // Chrome Private Network Access (PNA) header support for public Vercel domain -> private IP
  server.sendHeader("Access-Control-Allow-Private-Network", "true");
  server.sendHeader("Access-Control-Max-Age", "86400");
}

void sendJson(int code, const String& json) {
  addCorsHeaders();
  server.send(code, "application/json", json);
}

void handleOptions() {
  addCorsHeaders();
  server.send(204);
}

// ============================================================
//  EXECUTE A SINGLE STEP (direction: 0=LEFT, 1=RIGHT)
// ============================================================
void executeStep(int direction, int speedValue) {
  // Servo physical rotation speed:
  // Continuous rotation servo offset from neutral (90°):
  // Speed 10  -> offset = 15 (very slow rotation: 75° left / 105° right)
  // Speed 100 -> offset = 90 (maximum speed rotation: 0° left / 180° right)
  int speedClamped = constrain(speedValue, 10, 100);
  int offset = map(speedClamped, 10, 100, 15, 90);
  int duration = 180; // duration for one single mechanical step

  if (direction == 0) {  // LEFT
    if (LEFT_LIMIT_TRIGGERED) {
      Serial.println("[LIMIT] Left limit reached – left movement blocked");
      sendJson(403, "{\"ok\":false,\"reason\":\"left_limit_reached\"}");
      return;
    }
    myServo.write(90 - offset);
    Serial.printf("[SERVO] Moving LEFT (speed %d, angle %d)\n", speedClamped, 90 - offset);
  } else {  // RIGHT
    if (RIGHT_LIMIT_TRIGGERED) {
      Serial.println("[LIMIT] Right limit reached – right movement blocked");
      sendJson(403, "{\"ok\":false,\"reason\":\"right_limit_reached\"}");
      return;
    }
    myServo.write(90 + offset);
    Serial.printf("[SERVO] Moving RIGHT (speed %d, angle %d)\n", speedClamped, 90 + offset);
  }

  // Rotate for the step duration, checking limit switches every 10 ms
  unsigned long startTime = millis();
  while (millis() - startTime < (unsigned long)duration) {
    delay(10);
    if (direction == 0 && LEFT_LIMIT_TRIGGERED) {
      myServo.write(90);
      Serial.println("[LIMIT] Left limit triggered during step – stopping");
      sendJson(200, "{\"ok\":true,\"direction\":\"left\",\"stopped_by_limit\":true}");
      return;
    }
    if (direction == 1 && RIGHT_LIMIT_TRIGGERED) {
      myServo.write(90);
      Serial.println("[LIMIT] Right limit triggered during step – stopping");
      sendJson(200, "{\"ok\":true,\"direction\":\"right\",\"stopped_by_limit\":true}");
      return;
    }
  }

  // Stop at neutral (neutral = stopped for continuous rotation servo)
  myServo.write(90);
  Serial.println("[SERVO] Step completed – returned to neutral");
}

// ============================================================
//  EXECUTE MULTIPLE STEPS (for RESET / START)
// ============================================================
void executeSteps(int targetStep, int speedValue) {
  if (targetStep == stepPosition) {
    Serial.println("[POSITION] Already at target");
    return;
  }

  int diff = targetStep - stepPosition;  // positive = move RIGHT, negative = move LEFT
  int direction = (diff > 0) ? 1 : 0;    // 1=RIGHT, 0=LEFT
  int count = abs(diff);
  int speedClamped = constrain(speedValue, 10, 100);

  // Proportional delay between consecutive steps according to speed table:
  // Speed 10  -> 1500 ms delay (VERY SLOW)
  // Speed 50  ->  900 ms delay (MEDIUM)
  // Speed 100 ->  150 ms delay (VERY FAST)
  int stepDelay = map(speedClamped, 10, 100, 1500, 150);
  if (stepDelay < 150) stepDelay = 150;
  if (stepDelay > 1500) stepDelay = 1500;

  Serial.printf("[POSITION] Moving %d steps %s using speed %d (delay between steps: %d ms)\n",
                count, direction ? "RIGHT" : "LEFT", speedClamped, stepDelay);

  for (int i = 0; i < count; i++) {
    // Check if limit is reached before the step
    if (direction == 1 && RIGHT_LIMIT_TRIGGERED) {
      Serial.println("[LIMIT] Right limit reached – stopping sequence");
      break;
    }
    if (direction == 0 && LEFT_LIMIT_TRIGGERED) {
      Serial.println("[LIMIT] Left limit reached – stopping sequence");
      break;
    }

    executeStep(direction, speedClamped);
    stepPosition += (direction == 1) ? 1 : -1;
    Serial.printf("[POSITION] Step %d/%d, position=%d\n", i+1, count, stepPosition);

    // Wait the required proportional delay between movement steps
    if (i < count - 1) {
      delay(stepDelay);
    }
  }

  Serial.printf("[POSITION] Final position: %d\n", stepPosition);
}

// ============================================================
//  API HANDLERS
// ============================================================
void handlePortalRoot() {
  Serial.println("[HTTP] GET / -> Serving captive portal UI");
  addCorsHeaders();
  server.send_P(200, "text/html", PROVISION_UI);
}

void handlePing() {
  Serial.println("[HTTP] GET /ping");
  if (!isApModeActive && WiFi.status() == WL_CONNECTED) {
    String currentIP = WiFi.localIP().toString();
    sendJson(200, "{\"status\":\"connected\",\"ok\":true,\"ip\":\"" + currentIP + "\"}");
  } else if (isApModeActive) {
    String apIP = WiFi.softAPIP().toString();
    sendJson(200, "{\"status\":\"provisioning\",\"ok\":true,\"ip\":\"" + apIP + "\"}");
  } else {
    sendJson(503, "{\"status\":\"disconnected\",\"ok\":false,\"error\":\"Wi-Fi not connected\"}");
  }
}

void handleStatus() {
  Serial.println("[HTTP] GET /status");
  bool isConnected = (!isApModeActive && WiFi.status() == WL_CONNECTED);
  String currentIP = isConnected ? WiFi.localIP().toString() : (isApModeActive ? WiFi.softAPIP().toString() : "0.0.0.0");
  String modeStr = isApModeActive ? "provisioning" : "station";

  String json = "{\"ok\":" + String(isConnected || isApModeActive ? "true" : "false") +
                ",\"mode\":\"" + modeStr + "\"" +
                ",\"connected\":" + String(isConnected ? "true" : "false") +
                ",\"ip\":\"" + currentIP + "\"" +
                ",\"position\":" + String(stepPosition) +
                ",\"speed\":" + String(currentSpeed) +
                ",\"start\":" + String(startStep) +
                ",\"end\":" + String(endStep) + "}";
  sendJson(200, json);
}

void handleScan() {
  Serial.println("[HTTP] GET /scan -> Wi-Fi network survey requested");
  int n = WiFi.scanNetworks();
  String resp = "{";
  for (int i = 0; i < n; i++) {
    resp += "\"" + WiFi.SSID(i) + "\":0";
    if (i < n - 1) resp += ",";
  }
  resp += "}";
  WiFi.scanDelete();
  sendJson(200, resp);
}

void handleConnect() {
  Serial.println("[HTTP] POST /connect -> Received Wi-Fi credentials");
  if (!server.hasArg("ssid") || !server.hasArg("password")) {
    sendJson(400, "{\"error\":\"Missing configuration fields\"}");
    return;
  }
  String ssid = server.arg("ssid");
  String pass = server.arg("password");
  ssid.trim();
  pass.trim();
  Serial.printf("[NVS] Saving SSID to flash: %s\n", ssid.c_str());
  preferences.begin("robocam", false);
  preferences.putString("ssid", ssid);
  preferences.putString("pass", pass);
  preferences.end();
  sendJson(200, "{\"ok\":true,\"message\":\"Credentials saved. Rebooting...\"}");
  delay(2000);
  ESP.restart();
}

// ─── UPDATE SPEED ─────────────────────────────────────────────
void handleSetSpeed() {
  int speed = 50;
  if (server.hasArg("speed")) {
    speed = server.arg("speed").toInt();
  } else if (server.hasArg("value")) {
    speed = server.arg("value").toInt();
  }
  if (speed < 10) speed = 10;
  if (speed > 100) speed = 100;
  currentSpeed = speed;
  Serial.printf("[SPEED] GET /setspeed -> Updated to %d\n", currentSpeed);
  sendJson(200, "{\"ok\":true,\"speed\":" + String(currentSpeed) + "}");
}

// ─── LEFT / RIGHT (single step) ──────────────────────────────
void handleRight() {
  int speedValue = currentSpeed;
  if (server.hasArg("speed")) {
    speedValue = server.arg("speed").toInt();
  } else if (server.hasArg("value")) {
    speedValue = server.arg("value").toInt();
  } else if (server.hasArg("angle")) {
    speedValue = server.arg("angle").toInt();
  }
  if (speedValue < 10) speedValue = 10;
  if (speedValue > 100) speedValue = 100;
  currentSpeed = speedValue;
  Serial.printf("[HTTP] GET /right (speed: %d)\n", currentSpeed);

  executeStep(1, speedValue);
  stepPosition++;   // increment position for RIGHT
  sendJson(200, "{\"ok\":true,\"direction\":\"right\",\"position\":" + String(stepPosition) + "}");
}

void handleLeft() {
  int speedValue = currentSpeed;
  if (server.hasArg("speed")) {
    speedValue = server.arg("speed").toInt();
  } else if (server.hasArg("value")) {
    speedValue = server.arg("value").toInt();
  } else if (server.hasArg("angle")) {
    speedValue = server.arg("angle").toInt();
  }
  if (speedValue < 10) speedValue = 10;
  if (speedValue > 100) speedValue = 100;
  currentSpeed = speedValue;
  Serial.printf("[HTTP] GET /left (speed: %d)\n", currentSpeed);

  executeStep(0, speedValue);
  stepPosition--;   // decrement position for LEFT
  sendJson(200, "{\"ok\":true,\"direction\":\"left\",\"position\":" + String(stepPosition) + "}");
}

// ─── SET START / END (store current step position) ───────────
void handleSetStart() {
  startStep = stepPosition;
  Serial.printf("[HTTP] GET /set-start -> Start position: %d steps\n", startStep);
  sendJson(200, "{\"ok\":true,\"start\":" + String(startStep) + "}");
}

void handleSetEnd() {
  endStep = stepPosition;
  Serial.printf("[HTTP] GET /set-end -> End position: %d steps\n", endStep);
  sendJson(200, "{\"ok\":true,\"end\":" + String(endStep) + "}");
}

// ─── RESET ──────────────────────────────────────────────────────
void handleReset() {
  Serial.println("[HTTP] POST /reset -> Moving to Start position at speed 100");
  if (startStep == stepPosition) {
    sendJson(200, "{\"ok\":true,\"message\":\"Already at Start\"}");
    return;
  }
  // The ESP32 firmware forces restart speed to 100 and uses 150 ms delay
  executeSteps(startStep, 100);
  sendJson(200, "{\"ok\":true,\"target\":" + String(startStep) + ",\"position\":" + String(stepPosition) + "}");
}

// ─── START ──────────────────────────────────────────────────────
void handleStart() {
  Serial.println("[HTTP] POST /start -> Executing sweep to End position");
  if (server.hasArg("speed")) {
    currentSpeed = server.arg("speed").toInt();
  } else if (server.hasArg("value")) {
    currentSpeed = server.arg("value").toInt();
  }
  if (currentSpeed < 10) currentSpeed = 10;
  if (currentSpeed > 100) currentSpeed = 100;

  if (endStep == stepPosition) {
    sendJson(200, "{\"ok\":true,\"message\":\"Already at End\"}");
    return;
  }
  executeSteps(endStep, currentSpeed);
  sendJson(200, "{\"ok\":true,\"target\":" + String(endStep) + ",\"position\":" + String(stepPosition) + "}");
}

// ─── STOP ──────────────────────────────────────────────────────
void handleStop() {
  Serial.println("[HTTP] POST /stop -> Emergency halt command");
  myServo.write(90);
  sendJson(200, "{\"ok\":true}");
}

// ============================================================
//  WIFI EVENT HANDLER
// ============================================================
void onWiFiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  switch (event) {
    case ARDUINO_EVENT_WIFI_STA_START:
      Serial.println("[WIFI] STA interface started");
      break;
    case ARDUINO_EVENT_WIFI_STA_CONNECTED:
      Serial.println("[WIFI] Physical layer connected to router. Requesting DHCP IP...");
      break;
    case ARDUINO_EVENT_WIFI_STA_GOT_IP:
      Serial.println("\n[WIFI] =====================================");
      Serial.println("[WIFI] Successfully connected to Wi-Fi!");
      Serial.print("[WIFI] Dynamically Assigned IP: ");
      Serial.println(WiFi.localIP());
      Serial.print("[WIFI] Subnet Mask: ");
      Serial.println(WiFi.subnetMask());
      Serial.print("[WIFI] Gateway: ");
      Serial.println(WiFi.gatewayIP());
      Serial.print("[WIFI] Signal Strength (RSSI): ");
      Serial.print(WiFi.RSSI());
      Serial.println(" dBm");
      Serial.println("[WIFI] =====================================\n");
      break;
    case ARDUINO_EVENT_WIFI_STA_DISCONNECTED:
      Serial.printf("[WIFI] Disconnected from Wi-Fi. Reason code: %d\n", info.wifi_sta_disconnected.reason);
      break;
    default:
      break;
  }
}

// ============================================================
//  SERVER ROUTES REGISTRATION
// ============================================================
void registerServerRoutes() {
  // Collect headers for CORS origin matching and Chromium PNA support
  const char* headerkeys[] = {"Origin", "Access-Control-Request-Headers", "Access-Control-Request-Method", "Access-Control-Request-Private-Network"};
  server.collectHeaders(headerkeys, 4);

  // Standard API endpoints
  server.on("/",           HTTP_GET,     handlePortalRoot);
  server.on("/ping",       HTTP_GET,     handlePing);
  server.on("/status",     HTTP_GET,     handleStatus);
  server.on("/scan",       HTTP_GET,     handleScan);
  server.on("/connect",    HTTP_POST,    handleConnect);
  server.on("/setspeed",   HTTP_GET,     handleSetSpeed);
  server.on("/right",      HTTP_GET,     handleRight);
  server.on("/left",       HTTP_GET,     handleLeft);
  server.on("/set-start",  HTTP_GET,     handleSetStart);
  server.on("/set-end",    HTTP_GET,     handleSetEnd);
  server.on("/reset",      HTTP_POST,    handleReset);
  server.on("/start",      HTTP_POST,    handleStart);
  server.on("/stop",       HTTP_POST,    handleStop);

  // OPTIONS preflight handlers for browser CORS checks
  server.on("/",           HTTP_OPTIONS, handleOptions);
  server.on("/ping",       HTTP_OPTIONS, handleOptions);
  server.on("/status",     HTTP_OPTIONS, handleOptions);
  server.on("/scan",       HTTP_OPTIONS, handleOptions);
  server.on("/connect",    HTTP_OPTIONS, handleOptions);
  server.on("/setspeed",   HTTP_OPTIONS, handleOptions);
  server.on("/right",      HTTP_OPTIONS, handleOptions);
  server.on("/left",       HTTP_OPTIONS, handleOptions);
  server.on("/set-start",  HTTP_OPTIONS, handleOptions);
  server.on("/set-end",    HTTP_OPTIONS, handleOptions);
  server.on("/reset",      HTTP_OPTIONS, handleOptions);
  server.on("/start",      HTTP_OPTIONS, handleOptions);
  server.on("/stop",       HTTP_OPTIONS, handleOptions);

  // Catch-all handler for undefined routes and dynamic preflights
  server.onNotFound([]() {
    if (server.method() == HTTP_OPTIONS) {
      handleOptions();
    } else {
      sendJson(404, "{\"ok\":false,\"error\":\"Not found\"}");
    }
  });

  server.begin();
  Serial.print("[HTTP] Server listening on port 80 at http://");
  Serial.println(isApModeActive ? WiFi.softAPIP() : WiFi.localIP());
}

// ============================================================
//  AP FALLBACK MODE (When unconfigured or router out of range)
// ============================================================
void startAPFallbackMode() {
  Serial.println("\n[AP] Starting Access Point fallback mode...");
  isApModeActive = true;
  WiFi.softAPdisconnect(true);
  WiFi.disconnect(true, true);
  delay(300);
  WiFi.mode(WIFI_AP_STA);
  delay(100);

  bool success = WiFi.softAP(ap_ssid, ap_password, ap_channel, 0, 4);
  if (!success) {
    Serial.println("[AP] Initial beacon failed, retrying...");
    delay(500);
    WiFi.softAP(ap_ssid, ap_password, ap_channel, 0, 4);
  }

  Serial.println("[AP] =====================================");
  Serial.printf("[AP] Setup SSID: %s (No password)\n", ap_ssid);
  Serial.print("[AP] Gateway IP: http://");
  Serial.println(WiFi.softAPIP());
  Serial.println("[AP] =====================================");
  registerServerRoutes();
}

// ============================================================
//  SETUP INITIALIZATION
// ============================================================
void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n=============================================");
  Serial.println("   ROBOCAM ESP32-C6 HARDWARE FIRMWARE        ");
  Serial.println("=============================================");

  // Initialize NC limit switches with internal pull-up
  pinMode(LIMIT_SWITCH_LEFT, INPUT_PULLUP);
  pinMode(LIMIT_SWITCH_RIGHT, INPUT_PULLUP);
  Serial.println("[LIMIT] Limit switches initialized on GPIO0 and GPIO1");

  // Attach servo to pin 2 and center to neutral (90 deg)
  myServo.attach(SERVO_PIN, 500, 2500);
  myServo.write(90);
  stepPosition = 0;
  startStep = 0;
  endStep = 0;
  currentSpeed = 50;

  // Register asynchronous Wi-Fi diagnostic event monitor
  WiFi.onEvent(onWiFiEvent);

  // Read saved credentials from non-volatile flash storage
  preferences.begin("robocam", true);
  String saved_ssid = preferences.getString("ssid", "");
  String saved_pass = preferences.getString("pass", "");
  preferences.end();
  saved_ssid.trim();
  saved_pass.trim();

  if (saved_ssid.length() > 0) {
    Serial.printf("[WIFI] Connecting to saved network: %s\n", saved_ssid.c_str());
    WiFi.softAPdisconnect(true);
    delay(200);
    WiFi.mode(WIFI_STA); // Uses automatic DHCP – no static IP assigned
    delay(200);
    WiFi.begin(saved_ssid.c_str(), saved_pass.c_str());

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 30) {
      delay(500);
      Serial.print(".");
      attempts++;
    }
    Serial.println();

    if (WiFi.status() == WL_CONNECTED) {
      Serial.println("[WIFI] Connected successfully via DHCP.");
      Serial.print("[WIFI] Local IP: ");
      Serial.println(WiFi.localIP());
      WiFi.softAPdisconnect(true);
      isApModeActive = false;
      registerServerRoutes();
    } else {
      Serial.println("[WIFI] Connection timed out. Reverting to setup AP mode.");
      startAPFallbackMode();
    }
  } else {
    Serial.println("[WIFI] No saved credentials found. Starting setup AP mode.");
    startAPFallbackMode();
  }
}

// ============================================================
//  MAIN EXECUTION LOOP
// ============================================================
void loop() {
  // Process incoming HTTP requests from Vercel frontend / browser
  server.handleClient();

  // Non-blocking auto-reconnection if Wi-Fi drops in Station mode
  if (!isApModeActive && WiFi.status() != WL_CONNECTED) {
    unsigned long now = millis();
    if (now - lastReconnectAttempt >= RECONNECT_INTERVAL_MS) {
      lastReconnectAttempt = now;
      Serial.println("[WIFI] Link lost. Attempting non-blocking reconnect...");
      WiFi.reconnect();
    }
  }
}
