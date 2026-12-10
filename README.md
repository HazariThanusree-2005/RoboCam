# 📷 RoboCam — Smart Robotic Camera System

A modern mobile-first web app for controlling an ESP32-powered camera slider with timelapse recording.

## 🚀 Quick Start (Windows)

### Prerequisites
- Node.js 20 LTS (https://nodejs.org)
- npm (comes with Node.js)

### Install & Run

```cmd
cd robocam
npm install
npm run dev
```

The app will start at: **http://localhost:5173**

### Access from your phone or another computer

Make sure your computer running RoboCam and your phone/tablet are on the **same Wi-Fi network**, then open:

```
http://<YOUR-PC-WIFI-IP>:5173
```

To find your PC's IP on Windows:
```cmd
ipconfig
```
Look for `IPv4 Address` under your WiFi adapter.

In RoboCam, enter the ESP32's reserved address in the IP field and select **Connect**. Connect validates and saves the current field value in that browser's local storage before requesting `/ping`; **Save IP** is also available to save without connecting. The saved address is used by direct ESP32 requests after refresh/reopen.

---

## 📱 Features

### 🏠 Home
- Set the ESP32 IP in the Home screen and select **Save IP**
- Select **Connect** to verify the ESP32 with `/ping`
- Navigate to all 4 main sections

### ⚙️ Motion Setup
- Open back camera and set Start & End positions visually
- Preview the motion path before recording
- Configure pause duration at endpoints (cinematic effect)
- Load from built-in presets (Study, Desk, Product, Cooking)
- Save and manage your own custom presets

### ⚡ Speed Control
- Choose from Slow / Medium / Fast presets
- Fine-tune motor delay with a slider (5–100ms)
- Lower delay = faster motor movement

### 🎥 Start Capture
- Opens back camera automatically
- Select timelapse speed (4×, 8×, 16×)
- Sends motion data to ESP32 via HTTP POST
- Records video and saves to IndexedDB
- Stop button stops recording and signals ESP32

### 🎬 My Shots
- Browse all saved recordings
- Play directly in browser
- Download as webm/mp4 file
- Delete recordings

---

## 🔌 ESP32 Integration

The app sends HTTP requests to your ESP32 over local WiFi.

Enter the ESP32's static station IP in the Home screen and select **Connect**. RoboCam validates and saves that field value, then requests `http://<entered-IP>/ping`; the UI reports **CONNECTED** only when the endpoint confirms `{ "status": "connected", "ok": true }`. The saved address is used by subsequent ESP32 commands and is retained in that browser.

### Expected Endpoints

**POST** `http://<ESP32-IP>/start`
```json
{
  "startAngle": -45,
  "endAngle": 45,
  "delay": 30,
  "pauseDuration": 2,
  "preset": "My Setup"
}
```

**POST** `http://<ESP32-IP>/stop`
```json
{}
```

**GET** `http://<ESP32-IP>/ping`  
The frontend confirms the connection only when this returns JSON with `{"ok":true,"status":"connected"}`.

### CORS on ESP32

The firmware in this project already sends CORS headers, including the private-network response header. If changing the firmware or using a different ESP32 server, it must permit the frontend origin and required methods/headers:
```cpp
server.sendHeader("Access-Control-Allow-Origin", "*");
server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
```

---

## 📁 Project Structure

```
robocam/
├── public/
│   └── cam-icon.svg
├── src/
│   ├── components/
│   │   └── UI.jsx          # Reusable UI components
│   ├── context/
│   │   └── AppContext.jsx  # Global app state
│   ├── pages/
│   │   ├── HomePage.jsx
│   │   ├── MotionSetupPage.jsx
│   │   ├── SpeedControlPage.jsx
│   │   ├── CapturePage.jsx
│   │   └── MyShotsPage.jsx
│   ├── utils/
│   │   ├── db.js           # IndexedDB (recordings + presets)
│   │   └── esp32.js        # HTTP communication
│   ├── App.jsx
│   ├── main.jsx
│   └── index.css
├── index.html
├── package.json
├── vite.config.js
├── tailwind.config.js
└── postcss.config.js
```

---

## 🛠️ Build for Production

```cmd
npm run build
npm run preview
```

---

## ⚠️ Troubleshooting

**Camera not working on mobile?**
- Make sure you're accessing via `http://` (not `https://`) on local network
- Allow camera permissions in browser settings

**ESP32 not connecting?**
- Confirm the controller and ESP32 are on the same Wi-Fi network, the saved address matches the router's reservation, and the router does not isolate wireless clients.
- Open `http://<ESP32-IP>/ping` on the same device to confirm it responds with the expected connected JSON.
- Allow local-network access if the browser prompts (or enable it in site permissions if previously denied), and ensure the ESP32's CORS response permits the app.
- Browsers can block a plain-HTTP ESP32 when the RoboCam page is loaded over HTTPS (mixed content), and can restrict public-to-local network requests. Frontend code cannot bypass these browser security restrictions. Use a compatible local access setup and browser permissions; if required, configure HTTPS/proxy support on the device/network rather than weakening browser security.

**Test on a laptop and phone**
1. Connect the laptop and ESP32 to the same Wi-Fi network. Start the frontend with `npm run dev`.
2. Open `http://localhost:5173`, enter the ESP32's static IP in the Home screen, and select **Connect**. Confirm the `/ping` response is `{"status":"connected","ok":true,"ip":"..."}` and the UI shows **CONNECTED**.
3. Refresh the website and confirm the entered IP remains. Try an unreachable IP and confirm the UI shows **DISCONNECTED** with an error.
4. Repeat from a phone or tablet on the same Wi-Fi. Open `http://<YOUR-PC-WIFI-IP>:5173`, enter the ESP32 IP, and select **Connect**.
5. Browser CORS, local-network-access, and HTTPS mixed-content restrictions still apply. Frontend code cannot bypass them.

**npm install fails?**
- Make sure you're using Node.js 20 LTS
- Run: `npm cache clean --force` then retry
