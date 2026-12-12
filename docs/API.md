# ESP32 HTTP API

Served by `firmware/esp32_robot/esp32_robot.ino` on port 80 (plain HTTP, local network only, **no authentication**).
`/status` and `/control` responses carry CORS headers so the browser dashboard can call them.

## `GET /status`
```json
{
  "autoMode": true,
  "vacuumOn": true,
  "pumpOn": true,
  "movement": "FORWARD",
  "isPaused": false,
  "cleaningMode": 2,
  "battery": 100,
  "runtime": 120,
  "sensors": { "irLeft": "CLEAR", "irRight": "CLEAR", "frontDistance": 25, "backDistance": -1 },
  "avoidanceState": "IDLE",
  "wifiSignal": -45,
  "uptime": 3600
}
```
- `movement`: `IDLE`, `STOPPED`, `FORWARD`, `BACKWARD`, `LEFT`, `RIGHT`
- `sensors.irLeft/irRight`: `CLEAR` or `OBSTACLE`; distances are in cm, `-1` = no echo
- `avoidanceState`: `IDLE`, `BACKING`, `TURNING`
- `cleaningMode`: `0` vacuum only, `1` mop only (water pump), `2` both
- `battery` is a **fixed simulated value (100)**; the robot does not measure its battery.

## `POST /control`
Body: JSON (any `Content-Type`; the dashboard sends `text/plain` to skip a CORS preflight). All keys are optional.

| Key | Values | Effect |
|---|---|---|
| `autoMode` | bool | `true` = autonomous obstacle-avoiding drive; `false` = manual (motors stop) |
| `vacuum` | bool | vacuum motor on/off |
| `pump` | bool | water pump on/off |
| `movement` | `forward` `backward` `left` `right` `stop` | **manual mode only, and not while paused** |
| `pause` | bool | `true` stops the drive motors until set back to `false` |
| `cleaningMode` | 0, 1, 2 | sets vacuum/pump presets (0: vacuum on, pump off; 1: vacuum off, pump on; 2: both on) |

Keys are applied **in the order the firmware checks them**: `autoMode`, `vacuum`, `pump`, `movement`, `pause`, `cleaningMode`.
So `{"autoMode":false,"movement":"stop"}` first switches to manual, then stops.

Replies: `200 {"success":true}`, `400 {"error":"Invalid JSON"}` or `{"error":"No data"}`. `OPTIONS /control` returns `204`.

### Dead-man timeout (added in this version)
In manual mode a movement command only lasts **1.5 s** (`MOVE_TIMEOUT_MS`). The dashboard re-sends it every 400 ms while a button is held, so if the browser, laptop or Wi-Fi drops, the robot stops by itself.

## Mock server
`node tools/mock-esp32.js [port]` implements this API (including the manual-only rule, pause and the dead-man timeout) so the dashboard can be developed and tested without the robot. It is **not** the robot.
