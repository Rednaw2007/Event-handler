/*
  ESP32 DevKit V1 RFID Tap-to-Pay terminal for the TapFlow M-Pesa API.

  Required Arduino libraries:
    - MFRC522 by GithubCommunity
    - Adafruit GFX Library
    - Adafruit SSD1306
    - ArduinoJson
    WiFi, WiFiClientSecure, HTTPClient, and SPI are included with the ESP32 core.

  Configure WIFI_SSID, WIFI_PASSWORD, SERVER_URL, and DEVICE_TOKEN below
  before uploading. SERVER_URL must use HTTPS.

  Wiring:
    MFRC522: SS/SDA=5, SCK=18, MOSI=23, MISO=19, RST=4
    SSD1306: SDA=21, SCL=22
    Green LED=26, Red LED=27 (each LED must have a current-limiting resistor)
*/

#include <ArduinoJson.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <HTTPClient.h>
#include <MFRC522.h>
#include <SPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>

// Network and API configuration.
const char *WIFI_SSID = "Biggy home";
const char *WIFI_PASSWORD = "Chs@16293";
const char *SERVER_URL = "https://pouch-brittle-banked.ngrok-free.dev/";
const char *DEVICE_TOKEN = "CARD-001";

const char *DEVICE_ID = "GATE_01";
const uint8_t RFID_SS_PIN = 5;
const uint8_t RFID_RST_PIN = 4;
const uint8_t GREEN_LED_PIN = 26;
const uint8_t RED_LED_PIN = 27;

const uint32_t DUPLICATE_WINDOW_MS = 3000;
const uint32_t POLL_INTERVAL_MS = 2000;
const uint8_t POLL_ATTEMPTS = 15;
const uint16_t HTTP_TIMEOUT_MS = 10000;

Adafruit_SSD1306 display(128, 64, &Wire, -1);
MFRC522 rfid(RFID_SS_PIN, RFID_RST_PIN);

String baseUrl;
String previousUid;
uint32_t previousUidAt = 0;
bool hasPreviousUid = false;

enum TapResult {
  TAP_UNREGISTERED,
  TAP_STK_SENT,
  TAP_ERROR
};

void showLines(const char *line1, const char *line2 = "") {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 20);
  display.println(line1);
  if (line2[0] != '\0') {
    display.println(line2);
  }
  display.display();
}

void allLedsOff() {
  digitalWrite(GREEN_LED_PIN, LOW);
  digitalWrite(RED_LED_PIN, LOW);
}

void showError(const char *line1, const char *line2 = "") {
  showLines(line1, line2);
  digitalWrite(RED_LED_PIN, HIGH);
  delay(3000);
  digitalWrite(RED_LED_PIN, LOW);
}

bool connectWiFi(uint32_t timeoutMs) {
  if (WiFi.status() == WL_CONNECTED) {
    return true;
  }

  showLines("Connecting WiFi...");
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  const uint32_t startedAt = millis();
  while (WiFi.status() != WL_CONNECTED &&
         static_cast<uint32_t>(millis() - startedAt) < timeoutMs) {
    delay(250);
  }
  return WiFi.status() == WL_CONNECTED;
}

bool beginSecureRequest(HTTPClient &http, WiFiClientSecure &client,
                        const String &url, uint16_t timeoutMs = HTTP_TIMEOUT_MS) {
  if (WiFi.status() != WL_CONNECTED) {
    return false;
  }

  client.useBuiltinCACertBundle();
  http.setConnectTimeout(timeoutMs);
  http.setTimeout(timeoutMs);
  if (!http.begin(client, url)) {
    return false;
  }
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  return true;
}

void diagnoseHttps(const char *label, const String &url, const char *host) {
  HTTPClient http;
  WiFiClientSecure client;
  client.useBuiltinCACertBundle();
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);

  IPAddress resolvedIp;
  if (WiFi.hostByName(host, resolvedIp)) {
    Serial.printf("%s DNS: %s\n", label, resolvedIp.toString().c_str());
  } else {
    Serial.printf("%s DNS lookup failed for %s\n", label, host);
  }

  if (!http.begin(client, url)) {
    Serial.printf("%s: failed to initialize HTTPS request.\n", label);
    return;
  }

  const int httpCode = http.GET();
  if (httpCode <= 0) {
    char tlsError[128] = "";
    client.lastError(tlsError, sizeof(tlsError));
    Serial.printf("%s: HTTPS failed: %s; TLS detail: %s\n", label,
                  HTTPClient::errorToString(httpCode).c_str(), tlsError);
  } else {
    Serial.printf("%s: HTTPS connected; HTTP %d\n", label, httpCode);
  }
  http.end();
}

String uidToHex(const MFRC522::Uid &uid) {
  String result;
  result.reserve(uid.size * 2);
  char byteHex[3];
  for (byte i = 0; i < uid.size; ++i) {
    snprintf(byteHex, sizeof(byteHex), "%02X", uid.uidByte[i]);
    result += byteHex;
  }
  return result;
}

bool isDuplicateUid(const String &uid) {
  const uint32_t now = millis();
  if (hasPreviousUid && uid == previousUid &&
      static_cast<uint32_t>(now - previousUidAt) < DUPLICATE_WINDOW_MS) {
    return true;
  }
  previousUid = uid;
  previousUidAt = now;
  hasPreviousUid = true;
  return false;
}

bool parseJsonResponse(const String &body, JsonDocument &document) {
  const DeserializationError error = deserializeJson(document, body);
  if (error) {
    Serial.printf("Invalid API JSON response: %s\n", error.c_str());
    return false;
  }
  return true;
}

TapResult sendTap(const String &uid, String &checkoutRequestId) {
  HTTPClient http;
  WiFiClientSecure client;
  const String url = baseUrl + "/api/rfid/tap";
  if (!beginSecureRequest(http, client, url)) {
    Serial.println("Unable to start secure tap request.");
    return TAP_ERROR;
  }

  http.addHeader("Content-Type", "application/json");
  JsonDocument request;
  request["card_uid"] = uid;
  request["device_id"] = DEVICE_ID;
  String payload;
  serializeJson(request, payload);

  const int httpCode = http.POST(payload);
  if (httpCode < 200 || httpCode >= 300) {
    if (httpCode <= 0) {
      char tlsError[128] = "";
      client.lastError(tlsError, sizeof(tlsError));
      Serial.printf("Tap connection failed: %s; TLS detail: %s\n",
                    HTTPClient::errorToString(httpCode).c_str(), tlsError);
    } else {
      Serial.printf("Tap request failed with HTTP %d: %s\n",
                    httpCode, http.getString().c_str());
    }
    http.end();
    return TAP_ERROR;
  }

  JsonDocument response;
  const String body = http.getString();
  http.end();
  if (!parseJsonResponse(body, response)) {
    return TAP_ERROR;
  }

  const char *status = response["status"] | "";
  if (strcmp(status, "unregistered") == 0) {
    return TAP_UNREGISTERED;
  }
  if (strcmp(status, "stk_sent") == 0) {
    checkoutRequestId = response["checkout_request_id"] | "";
    if (checkoutRequestId.length() > 0) {
      return TAP_STK_SENT;
    }
  }

  Serial.printf("Unexpected tap API response status: %s\n", status);
  return TAP_ERROR;
}

String urlEncode(const String &value) {
  const char hex[] = "0123456789ABCDEF";
  String encoded;
  encoded.reserve(value.length() * 3);
  for (size_t i = 0; i < value.length(); ++i) {
    const uint8_t c = static_cast<uint8_t>(value[i]);
    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
        (c >= '0' && c <= '9') || c == '-' || c == '_' ||
        c == '.' || c == '~') {
      encoded += static_cast<char>(c);
    } else {
      encoded += '%';
      encoded += hex[c >> 4];
      encoded += hex[c & 0x0F];
    }
  }
  return encoded;
}

bool getPaymentStatus(const String &checkoutRequestId, String &status,
                      uint16_t timeoutMs) {
  HTTPClient http;
  WiFiClientSecure client;
  const String url = baseUrl + "/api/rfid/status/" + urlEncode(checkoutRequestId);
  if (!beginSecureRequest(http, client, url, timeoutMs)) {
    Serial.println("Unable to start secure status request.");
    return false;
  }

  const int httpCode = http.GET();
  if (httpCode < 200 || httpCode >= 300) {
    Serial.printf("Status request failed with HTTP %d: %s\n",
                  httpCode, http.getString().c_str());
    http.end();
    return false;
  }

  JsonDocument response;
  const String body = http.getString();
  http.end();
  if (!parseJsonResponse(body, response)) {
    return false;
  }

  status = response["status"] | "";
  return status.length() > 0;
}

bool pollForPayment(const String &checkoutRequestId) {
  showLines("Check phone for", "M-Pesa PIN...");

  const uint32_t startedAt = millis();
  uint32_t nextPollAt = startedAt + POLL_INTERVAL_MS;
  for (uint8_t attempt = 0; attempt < POLL_ATTEMPTS; ++attempt) {
    while (static_cast<int32_t>(millis() - nextPollAt) < 0) {
      delay(20);
    }

    const uint32_t elapsed = static_cast<uint32_t>(millis() - startedAt);
    if (elapsed >= POLL_INTERVAL_MS * POLL_ATTEMPTS) {
      break;
    }
    const uint32_t remainingMs = POLL_INTERVAL_MS * POLL_ATTEMPTS - elapsed;
    const uint16_t requestTimeout = static_cast<uint16_t>(
        remainingMs < HTTP_TIMEOUT_MS ? remainingMs : HTTP_TIMEOUT_MS);

    String status;
    if (getPaymentStatus(checkoutRequestId, status, requestTimeout)) {
      if (status == "Paid") {
        showLines("Payment Confirmed!", "Welcome");
        digitalWrite(GREEN_LED_PIN, HIGH);
        delay(3000);
        digitalWrite(GREEN_LED_PIN, LOW);
        return true;
      }
      if (status == "Failed") {
        break;
      }
      if (status != "Pending") {
        Serial.printf("Unexpected payment status: %s\n", status.c_str());
      }
    }

    const uint32_t nextScheduledAt = nextPollAt + POLL_INTERVAL_MS;
    const uint32_t afterRequest = millis();
    nextPollAt = static_cast<int32_t>(afterRequest - nextScheduledAt) > 0
                     ? afterRequest + POLL_INTERVAL_MS
                     : nextScheduledAt;
  }

  showError("Payment Failed /", "Timeout");
  return false;
}

void handleCardTap(const String &uid) {
  Serial.printf("Card UID: %s\n", uid.c_str());
  showLines("Processing...");

  String checkoutRequestId;
  const TapResult result = sendTap(uid, checkoutRequestId);
  if (result == TAP_UNREGISTERED) {
    showLines("Card Unregistered");
    for (uint8_t i = 0; i < 8; ++i) {
      digitalWrite(RED_LED_PIN, (i % 2) == 0 ? HIGH : LOW);
      delay(250);
    }
    digitalWrite(RED_LED_PIN, LOW);
  } else if (result == TAP_STK_SENT) {
    pollForPayment(checkoutRequestId);
  } else {
    showError("Payment request", "failed");
  }

  allLedsOff();
  showLines("Ready - Tap Card");
}

void setup() {
  Serial.begin(115200);
  pinMode(GREEN_LED_PIN, OUTPUT);
  pinMode(RED_LED_PIN, OUTPUT);
  allLedsOff();

  Wire.begin(21, 22);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("SSD1306 initialization failed.");
    digitalWrite(RED_LED_PIN, HIGH);
    while (true) {
      delay(1000);
    }
  }

  SPI.begin(18, 19, 23, RFID_SS_PIN);
  rfid.PCD_Init();

  baseUrl = SERVER_URL;
  baseUrl.trim();
  while (baseUrl.endsWith("/")) {
    baseUrl.remove(baseUrl.length() - 1);
  }
  String serverHost = baseUrl;
  if (serverHost.startsWith("https://")) {
    serverHost.remove(0, 8);
  }
  const int pathStart = serverHost.indexOf('/');
  if (pathStart >= 0) {
    serverHost = serverHost.substring(0, pathStart);
  }

  WiFi.mode(WIFI_STA);
  while (!connectWiFi(20000)) {
    showLines("WiFi unavailable", "Retrying...");
    delay(2000);
  }

  Serial.print("Connected to WiFi. IP: ");
  Serial.println(WiFi.localIP());
  diagnoseHttps("Public HTTPS test", "https://example.com/", "example.com");
  diagnoseHttps("TapFlow API HTTPS test", baseUrl + "/api/health",
                serverHost.c_str());
  showLines("Ready - Tap Card");
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    allLedsOff();
    if (!connectWiFi(15000)) {
      showLines("WiFi unavailable", "Retrying...");
      delay(2000);
      return;
    }
    showLines("Ready - Tap Card");
  }

  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) {
    delay(20);
    return;
  }

  const String uid = uidToHex(rfid.uid);
  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();

  if (!isDuplicateUid(uid)) {
    handleCardTap(uid);
  }
}
