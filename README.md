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

In RoboCam, enter the ESP32's reserved address in the IP field and select **Save IP**, then select **Connect**. The address is saved in that browser's local storage and is used by the direct ESP32 requests after refresh/reopen.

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

For a stable address, create a DHCP reservation for the XIAO ESP32-C6 in your router using its Wi-Fi MAC address. The existing firmware joins the selected network through the `RoboCam_Setup` provisioning portal and obtains its address from the router; a DHCP reservation keeps that assigned address consistent. Save the reserved address in RoboCam's Home screen. The **Save IP** setting is per browser/device, so enter it on each phone, tablet, or computer that will control RoboCam.

The existing setup workflow is unchanged: join the `RoboCam_Setup` Wi-Fi network, open its setup portal, select the home Wi-Fi and save its credentials, then reconnect the controller and ESP32 to the home Wi-Fi.

The frontend Wi-Fi setup screen uses the firmware's AP at `192.168.4.1`: `GET /scan` returns an object mapping SSIDs to `0`; the current firmware does not include signal strength or security fields. It accepts `POST /connect` as `application/x-www-form-urlencoded` fields `ssid` and `password`, then responds with `{ "ok": true, "message": "Credentials saved. Rebooting..." }` and restarts. After the controller is manually moved to the home Wi-Fi, the frontend checks the reserved station IP using `/ping` and saves the returned `ip` only after `/ping` confirms `status: "connected"`.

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
│   │   ├── WifiSetupPage.jsx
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
1. Create a DHCP reservation for the ESP32 at `10.223.162.120`. Start the frontend with `npm run dev`.
2. Connect the laptop to `RoboCam_Setup` and open RoboCam from a browser that can reach the laptop's Vite server. Scan, select the home Wi-Fi, enter its password (or leave it blank for an open network), and select **Connect**.
3. The ESP32 reboots after accepting credentials. Manually connect the laptop to the home Wi-Fi. Keep RoboCam open; it retries `/ping` at the reserved IP and opens the existing controls only after a connected response includes a valid IP.
4. Repeat on a phone/tablet: connect it to `RoboCam_Setup`, open the frontend if the browser/network setup allows access to it, scan and submit credentials, then manually switch the phone to the home Wi-Fi. The browser does not switch Wi-Fi networks for you.
5. Browser same-origin, CORS, HTTPS mixed-content, and local-network-access rules still apply. A remote HTTPS frontend may be blocked from calling the ESP32's plain-HTTP AP; frontend code cannot bypass that restriction.

**npm install fails?**
- Make sure you're using Node.js 20 LTS
- Run: `npm cache clean --force` then retry
