# Hardware

ESP32 Dev Module (Wi-Fi web server, Arduino framework).

| Part | Role | ESP32 pins |
|---|---|---|
| L298N motor driver | two drive motors | IN1 = 5, IN2 = 17, IN3 = 16, IN4 = 4 |
| L293D motor driver | mop motor(s) | IN1 = 19, IN2 = 18 |
| HC-SR04 (front) | obstacle distance | Trig = 27, Echo = 26 |
| HC-SR04 (back) | distance (reported only) | Trig = 25, Echo = 33 |
| IR obstacle sensor, left | side obstacle (LOW = obstacle) | 34 |
| IR obstacle sensor, right | side obstacle (LOW = obstacle) | 35 |
| Water pump (via driver/relay) | wet mopping | 23 (HIGH = on) |
| Vacuum motor (via driver/relay) | dry vacuuming | 22 (**LOW = on**, active-low) |

## Behaviour of this firmware
- **Mop motor** runs continuously from boot; the software cannot switch it off.
- **Autonomous mode** (default at boot): drives forward; front ultrasonic <= 5 cm triggers back-up 0.5 s then a random-direction turn of 0.7 s; left IR obstacle turns right; right IR obstacle turns left. Sensors are polled every 150 ms.
- The **rear ultrasonic** is measured and reported but is not used for avoidance.
- **No fall / edge sensor is read** in this firmware (it is disabled in the code; there is no pin defined for it).
- **Battery** is not measured (the status field is a constant).
- `FALL SENSOR DISABLED` is printed on the serial monitor at boot.

## Power (as built, from the author)
12 V 7 Ah battery feeding everything through DC-DC buck converters (plus a 3.3 V rail for the ESP32); 8 V vacuum motor; 5 V water pump; two mop motors counter-rotating from one shared L293D channel.

## First-power-up warning
The robot starts in **autonomous mode** as soon as it joins Wi-Fi. For the first tests, lift the drive wheels off the ground or keep a hand on the battery switch.
