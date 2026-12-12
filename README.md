# CRV01 Cleaning Robot: ESP32 control + voice dashboard

A dual-mode (vacuum + wet mopping) floor-cleaning robot built on an **ESP32**, with a **browser dashboard** that controls it over Wi-Fi by **buttons, keyboard or voice**. Voice and text commands are parsed in the browser and sent to the robot's real HTTP API.

Mini project, B.Tech CSE (AI), Adi Shankara Institute of Engineering and Technology, Kalady. Built by **Nima Fathima**.

## What is verified (and what is not)
| Part | Status |
|---|---|
| Command parser (voice/text -> robot command) | **Unit-tested** (12 tests) |
| Dashboard <-> API pipeline, manual-only movement, pause, dead-man timeout, emergency stop, CORS | **Tested end to end against `tools/mock-esp32.js`** (9 tests) and by a headless-Chrome run of the built page against the mock |
| Browser speech recognition (microphone) | Works through the Web Speech API; **not covered by automated tests** (needs a real microphone) |
| `firmware/esp32_robot/esp32_robot.ino` | The original control firmware **plus three small edits** (below). **The edited sketch has not been compiled or flashed by the person who documented it**; compile and test it with the wheels lifted before a demo |
| Real robot with the new dashboard | **Not yet tested on hardware** |

## Features
- Live status: mode, movement, cleaning mode, vacuum/pump, front/back distance, IR sensors, avoidance state, Wi-Fi signal
- Autonomous start, manual mode, pause/resume, cleaning presets (vacuum only / mop only / both), vacuum and pump switches
- Manual drive with on-screen D-pad or W/A/S/D (hold to move, release to stop)
- **Voice and typed commands** with spoken replies, for example: *start cleaning, pause, resume, vacuum only, mop mode, vacuum and mop, pump off, manual mode, forward, turn left, stop, emergency stop*
- **Emergency stop** button and the Space key: manual mode, vacuum off, pump off, motors stop

## Safety design
- **Dead-man timeout (firmware):** a manual move expires after 1.5 s unless re-sent; the dashboard re-sends every 400 ms while held. If the browser, laptop or Wi-Fi drops, the robot stops.
- Movement commands are **only accepted in manual mode and not while paused** (firmware) and the dashboard refuses to send them otherwise.
- Voice movement is a **1.5 s step**, never an open-ended move.
- "Stop everything" and "emergency stop" are parsed first, so they win over any other words in the sentence.
- There is **no authentication**: anyone on the same network who knows the IP can drive the robot. Use a trusted network.

## Quick start
### 1. Flash the robot
1. Install the Arduino IDE with the **ESP32** board package and the **ArduinoJson 6.x** library.
2. In `firmware/esp32_robot/esp32_robot.ino` set `WIFI_SSID` and `WIFI_PASS` (placeholders are committed; **never commit real credentials**).
3. Board: *ESP32 Dev Module*. Upload, open the Serial Monitor at 115200 baud and note the IP address.
4. **The robot starts in autonomous mode as soon as it connects**: keep the wheels off the ground for first tests.

### 2. Run the dashboard (on a laptop on the same Wi-Fi)
```bash
cd app
npm install
npm run dev          # http://localhost:5173
```
Open it in **Chrome or Edge**, enter the robot's IP, press *Connect*.
- Voice needs Chrome/Edge (Web Speech API; recognition goes through the browser vendor's online service) and works on `localhost`. A phone opening the laptop's `http://192.168...` address will not get microphone access because that is not a secure context.
- The page is plain HTTP calling a plain-HTTP robot, so it must run locally; hosting it on an HTTPS site (such as GitHub Pages) would be blocked by the browser as mixed content.

### 3. Try it without the robot
```bash
node tools/mock-esp32.js 8080     # in one terminal (not a real robot)
cd app && npm run dev             # enter  localhost:8080  as the IP
cd app && npm test                # 21 tests
```

## Changes made to the original firmware
1. Wi-Fi credentials replaced by placeholders.
2. **CORS headers and an `OPTIONS /control` handler** so the browser dashboard can call the robot; the old `/` page (it sent a gzip header with a non-gzip body) is now a plain-text note.
3. **Dead-man timeout** for manual movement (see Safety design).

Everything else (pins, sensor logic, avoidance sequence, mop/vacuum/pump logic) is unchanged.

## Known limitations
- Battery is **not measured**; the firmware reports a constant and the dashboard hides it.
- The mop motor runs continuously and cannot be switched by software.
- No fall/edge sensor is read in this firmware; the rear ultrasonic is reported but unused for avoidance.
- Autonomous behaviour is simple reactive avoidance (no mapping or coverage planning).
- No authentication or encryption; local network only.
- Voice commands use a small keyword parser, not a language model; unusual phrasing is rejected rather than guessed.

## Project structure
```
firmware/esp32_robot/esp32_robot.ino   ESP32 firmware (Wi-Fi web server, sensors, motors)
app/                                   React + Vite dashboard (status, controls, voice, log)
  src/lib/commands.js                  voice/text parser + command -> payload mapping (unit-tested)
  src/lib/robotApi.js                  client for GET /status and POST /control
tools/mock-esp32.js                    mock robot for development and tests
docs/API.md  docs/HARDWARE.md          API reference; pins, behaviour, power
```

## History
This repository merges two earlier prototypes: a web control dashboard with the ESP32 firmware, and a separate voice-command UI that only simulated the robot (timer-driven battery, a 5-second fake schedule, no hardware calls). The voice-command idea was kept and now drives the real API; the simulation was removed.

## Roadmap
- Measure battery voltage (voltage divider on an ADC pin) and report it
- Fall/edge sensor and rear-sensor avoidance
- Authentication (token) and optional on-device scheduling
- Optional language-model command parsing (API key supplied by the user at runtime, never committed)
