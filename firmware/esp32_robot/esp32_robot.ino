#include <WiFi.h>
#include <WebServer.h>
#include <ArduinoJson.h>

// ----------- WiFi -----------
const char* WIFI_SSID = "YOUR_WIFI_NAME";   // <- set before flashing; never commit real credentials
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";

WebServer server(80);

// ----------- Pin Definitions -----------
const int IN1_L293D = 19;
const int IN2_L293D = 18;
const int IN1_L298N = 5;
const int IN2_L298N = 17;
const int IN3_L298N = 16;
const int IN4_L298N = 4;

const int trigFront = 27, echoFront = 26;
const int trigBack  = 25, echoBack  = 33;

const int pumpPin   = 23;
const int vacuumPin = 22;

const int irLeft  = 34;
const int irRight = 35;

// ----------- State -----------
bool autoMode = true;
bool vacuumOn = true;
bool pumpOn = true;
bool isPaused = false;
int cleaningMode = 2;  // 0=vacuum, 1=mop, 2=both
int batteryPercent = 100;  // Simulated battery level
unsigned long startTime = 0;

// ----------- Timing -----------
unsigned long lastSensorPoll = 0;
unsigned long lastSensorLog  = 0;

// ----------- Sensors -----------
int sLeftIR = HIGH;
int sRightIR = HIGH;
int sFrontUS = 99;
int sBackUS  = 99;

// ----------- Avoidance -----------
enum AvoidState { A_IDLE, A_BACK, A_TURN };
AvoidState avoidState = A_IDLE;
unsigned long avoidPhaseStart = 0;
unsigned long avoidDuration = 0;
char plannedTurn = 'R';

// ----------- Movement State -----------
String currentMovement = "IDLE";

// Dead-man timeout: in manual mode, a movement command only lasts this long unless the
// dashboard keeps re-sending it. If the browser/Wi-Fi drops, the robot stops by itself.
const unsigned long MOVE_TIMEOUT_MS = 1500;
unsigned long lastMoveCmd = 0;

// ----------- Forward Declarations -----------
int  stableRead(int pin);
int  getDistance(int trigPin, int echoPin);
void scheduleAvoid(const char* reason, char turnDir);
bool detectObstacleLogic();
void runAuto();
void updatePump();
void stopMotors();
void moveForward();
void moveBackward();
void turnLeft();
void turnRight();

// ----------- Web Server Handlers -----------
void handleRoot();
void handleStatus();
void handleControl();
void handleNotFound();
void handleOptions();
void addCors();

// ----------- Setup -----------
void setup() {
  Serial.begin(115200);
  Serial.println("\n=== ROBOT BOOT ===");
  Serial.println("✔ IR LOGIC FIXED (LOW = OBSTACLE)");
  Serial.println("⚠ FALL SENSOR DISABLED");

  pinMode(IN1_L293D, OUTPUT);
  pinMode(IN2_L293D, OUTPUT);
  pinMode(IN1_L298N, OUTPUT);
  pinMode(IN2_L298N, OUTPUT);
  pinMode(IN3_L298N, OUTPUT);
  pinMode(IN4_L298N, OUTPUT);

  pinMode(pumpPin, OUTPUT);
  pinMode(vacuumPin, OUTPUT);

  pinMode(trigFront, OUTPUT);
  pinMode(echoFront, INPUT);
  pinMode(trigBack, OUTPUT);
  pinMode(echoBack, INPUT);

  pinMode(irLeft, INPUT);
  pinMode(irRight, INPUT);

  // Mop motor always ON (forward)
  digitalWrite(IN1_L293D, HIGH);
  digitalWrite(IN2_L293D, LOW);

  digitalWrite(vacuumPin, LOW);
  digitalWrite(pumpPin, HIGH);

  // Connect to WiFi
  Serial.print("Connecting to WiFi");
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\n✔ WiFi Connected!");
  Serial.print("IP Address: ");
  Serial.println(WiFi.localIP());

  // Setup web server routes
  server.on("/", handleRoot);
  server.on("/status", handleStatus);
  server.on("/control", HTTP_POST, handleControl);
  server.on("/control", HTTP_OPTIONS, handleOptions);
  server.onNotFound(handleNotFound);

  server.begin();
  Serial.println("✔ Web Server Started");
  
  // Initialize start time
  startTime = millis();
}

// ----------- Loop -----------
void loop() {
  server.handleClient();
  
  unsigned long now = millis();

  // -------- Sensor Poll --------
  if (now - lastSensorPoll >= 150) {
    lastSensorPoll = now;

    sLeftIR  = stableRead(irLeft);
    sRightIR = stableRead(irRight);
    sFrontUS = getDistance(trigFront, echoFront);
    sBackUS  = getDistance(trigBack, echoBack);
  }

  // -------- Sensor Logs --------
  if (now - lastSensorLog >= 500) {
    lastSensorLog = now;
    Serial.printf(
      "[SENS] IR(L,R)=%s,%s | US(F,B)=%d,%d | FALL=DISABLED\n",
      sLeftIR  == LOW ? "BLOCK" : "CLEAR",
      sRightIR == LOW ? "BLOCK" : "CLEAR",
      sFrontUS,
      sBackUS
    );
  }

  updatePump();

  // Dead-man stop for manual driving
  if (!autoMode && !isPaused && currentMovement != "STOPPED" && currentMovement != "IDLE"
      && (now - lastMoveCmd) > MOVE_TIMEOUT_MS) {
    stopMotors();
    Serial.println("[SAFETY] Manual move timed out -> STOP");
  }

  // Only run auto mode if not paused
  if (autoMode && !isPaused) runAuto();
  else if (isPaused) stopMotors();
}

// ----------- Web Handlers -----------
void addCors() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void handleOptions() {
  addCors();
  server.send(204);
}

void handleRoot() {
  server.send(200, "text/plain",
              "ESP32 cleaning robot API. GET /status, POST /control. Open the dashboard app and enter this IP address.");
}

void handleStatus() {
  StaticJsonDocument<512> doc;
  
  doc["autoMode"] = autoMode;
  doc["vacuumOn"] = vacuumOn;
  doc["pumpOn"] = pumpOn;
  doc["movement"] = currentMovement;
  doc["isPaused"] = isPaused;
  doc["cleaningMode"] = cleaningMode;
  doc["battery"] = batteryPercent;
  doc["runtime"] = (millis() - startTime) / 1000;
  
  JsonObject sensors = doc.createNestedObject("sensors");
  sensors["irLeft"] = (sLeftIR == LOW) ? "OBSTACLE" : "CLEAR";
  sensors["irRight"] = (sRightIR == LOW) ? "OBSTACLE" : "CLEAR";
  sensors["frontDistance"] = sFrontUS;
  sensors["backDistance"] = sBackUS;
  
  doc["avoidanceState"] = (avoidState == A_IDLE) ? "IDLE" : 
                          (avoidState == A_BACK) ? "BACKING" : "TURNING";
  doc["wifiSignal"] = WiFi.RSSI();
  doc["uptime"] = millis() / 1000;

  String response;
  serializeJson(doc, response);
  
  addCors();
  server.send(200, "application/json", response);
}

void handleControl() {
  if (server.hasArg("plain")) {
    StaticJsonDocument<256> doc;
    DeserializationError error = deserializeJson(doc, server.arg("plain"));
    
    if (error) {
      addCors();
      server.send(400, "application/json", "{\"error\":\"Invalid JSON\"}");
      return;
    }

    if (doc.containsKey("autoMode")) {
      autoMode = doc["autoMode"];
      if (!autoMode) stopMotors();
      Serial.printf("[WEB] Auto Mode: %s\n", autoMode ? "ON" : "OFF");
    }

    if (doc.containsKey("vacuum")) {
      vacuumOn = doc["vacuum"];
      Serial.printf("[WEB] Vacuum: %s\n", vacuumOn ? "ON" : "OFF");
    }

    if (doc.containsKey("pump")) {
      pumpOn = doc["pump"];
      digitalWrite(pumpPin, pumpOn ? HIGH : LOW);
      Serial.printf("[WEB] Pump: %s\n", pumpOn ? "ON" : "OFF");
    }

    if (doc.containsKey("movement") && !autoMode && !isPaused) {
      String move = doc["movement"].as<String>();
      
      if (move == "forward") moveForward();
      else if (move == "backward") moveBackward();
      else if (move == "left") turnLeft();
      else if (move == "right") turnRight();
      else if (move == "stop") stopMotors();
      
      lastMoveCmd = millis();
      Serial.printf("[WEB] Manual Move: %s\n", move.c_str());
    }
    
    if (doc.containsKey("pause")) {
      isPaused = doc["pause"];
      Serial.printf("[WEB] Pause: %s\n", isPaused ? "YES" : "NO");
      if (isPaused) stopMotors();
    }
    
    if (doc.containsKey("cleaningMode")) {
      cleaningMode = doc["cleaningMode"];
      Serial.printf("[WEB] Cleaning Mode: %d\n", cleaningMode);
      // Update vacuum and pump based on mode
      if (cleaningMode == 0) {  // Vacuum only
        vacuumOn = true;
        pumpOn = false;
      } else if (cleaningMode == 1) {  // Mop only
        vacuumOn = false;
        pumpOn = true;
      } else {  // Both
        vacuumOn = true;
        pumpOn = true;
      }
      digitalWrite(pumpPin, pumpOn ? HIGH : LOW);
    }

    addCors();
    server.send(200, "application/json", "{\"success\":true}");
  } else {
    addCors();
    server.send(400, "application/json", "{\"error\":\"No data\"}");
  }
}

void handleNotFound() {
  server.send(404, "text/plain", "404: Not Found");
}

// ----------- Movement Functions -----------
void stopMotors() {
  digitalWrite(IN1_L298N, LOW);
  digitalWrite(IN2_L298N, LOW);
  digitalWrite(IN3_L298N, LOW);
  digitalWrite(IN4_L298N, LOW);
  currentMovement = "STOPPED";
}

void moveForward() {
  digitalWrite(IN1_L298N, HIGH);
  digitalWrite(IN2_L298N, LOW);
  digitalWrite(IN3_L298N, HIGH);
  digitalWrite(IN4_L298N, LOW);
  currentMovement = "FORWARD";
}

void moveBackward() {
  digitalWrite(IN1_L298N, LOW);
  digitalWrite(IN2_L298N, HIGH);
  digitalWrite(IN3_L298N, LOW);
  digitalWrite(IN4_L298N, HIGH);
  currentMovement = "BACKWARD";
}

void turnLeft() {
  digitalWrite(IN1_L298N, HIGH);
  digitalWrite(IN2_L298N, LOW);
  digitalWrite(IN3_L298N, LOW);
  digitalWrite(IN4_L298N, HIGH);
  currentMovement = "LEFT";
}

void turnRight() {
  digitalWrite(IN1_L298N, LOW);
  digitalWrite(IN2_L298N, HIGH);
  digitalWrite(IN3_L298N, HIGH);
  digitalWrite(IN4_L298N, LOW);
  currentMovement = "RIGHT";
}

// ----------- Autonomous Logic -----------
void runAuto() {
  unsigned long now = millis();

  // Avoidance sequence running
  if (avoidState != A_IDLE) {

    if (avoidState == A_BACK) {
      moveBackward();

      if (now - avoidPhaseStart >= avoidDuration) {
        avoidState = A_TURN;
        avoidPhaseStart = now;
        avoidDuration = 700;
        Serial.printf("[AVOID] TURN %c\n", plannedTurn);
      }
    }

    else if (avoidState == A_TURN) {
      if (plannedTurn == 'L') {
        turnLeft();
      } else {
        turnRight();
      }

      if (now - avoidPhaseStart >= avoidDuration) {
        avoidState = A_IDLE;
        Serial.println("[AVOID] DONE → Forward");
      }
    }
    return;
  }

  // Normal forward / obstacle detect
  if (!detectObstacleLogic()) {
    moveForward();
  }
}

// ----------- Obstacle Detection -----------
bool detectObstacleLogic() {

  // Front ultrasonic
  if (sFrontUS != -1 && sFrontUS <= 5) {
    Serial.println("[DETECT] FRONT ultrasonic");
    scheduleAvoid("front ultrasonic", random(2) ? 'L' : 'R');
    return true;
  }

  // LEFT IR (LOW = obstacle)
  if (sLeftIR == LOW) {
    Serial.println("[DETECT] LEFT IR");
    scheduleAvoid("left IR", 'R');
    return true;
  }

  // RIGHT IR (LOW = obstacle)
  if (sRightIR == LOW) {
    Serial.println("[DETECT] RIGHT IR");
    scheduleAvoid("right IR", 'L');
    return true;
  }

  return false;
}

// ----------- Avoid Scheduler -----------
void scheduleAvoid(const char* reason, char turnDir) {
  Serial.printf("[AVOID] Reason: %s | BACK 500ms | Turn %c\n", reason, turnDir);
  avoidState = A_BACK;
  avoidPhaseStart = millis();
  avoidDuration = 500;
  plannedTurn = turnDir;
}

// ----------- Pump / Vacuum -----------
void updatePump() {
  digitalWrite(vacuumPin, vacuumOn ? LOW : HIGH);
}

// ----------- Helpers -----------
int stableRead(int pin) {
  int highCount = 0;
  for (int i = 0; i < 5; i++) {
    if (digitalRead(pin) == HIGH) highCount++;
    delayMicroseconds(300);
  }
  return (highCount >= 3) ? HIGH : LOW;
}

int getDistance(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  long duration = pulseIn(echoPin, HIGH, 23000);
  if (duration == 0) return -1;

  return duration * 0.0343 / 2;
}
