# Onramp.money & Transnova API Integration Specification
### Complete Technical Reference, Endpoint Guide & Event Lifecycle

---

## 1. Architecture Overview

Transnova integrates **Onramp.money** to allow users in India to purchase **Polygon USDC** seamlessly via domestic instant payment methods (**UPI & IMPS**) and automatically credit the tokens to their **Circle Developer-Controlled Smart Contract Account (SCA)**.

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Flutter Mobile / Web)
    participant TN as Transnova Backend (Node.js/Express)
    participant OM as Onramp.money (API & Hosted Widget)
    participant Circle as Circle Web3 Services (Polygon Amoy SCA)

    Note over User,OM: Phase 1: Rate Discovery & Order Formulation
    User->>OM: GET /onramp/api/v2/buy/public/allConfig
    OM-->>User: Returns Live Price (1 USDC = ₹94.48 INR)
    
    User->>TN: POST /api/v1/onramp/widget-url
    TN->>Circle: Query User Primary Circle SCA
    Circle-->>TN: 0x6a97...d68b (MATIC-AMOY)
    TN->>TN: Compute HMAC-SHA256 Signature (sorted query params)
    TN-->>User: Returns signed Widget URL & Pending Transaction Ref

    Note over User,OM: Phase 2: Instant Domestic Payment (UPI)
    User->>OM: Opens Widget URL in Browser / In-App WebView
    User->>OM: Completes UPI Payment (Sandbox OTP: 123456)
    
    Note over OM,Circle: Phase 3: On-Chain Settlement & Webhook
    OM->>Circle: Transfers USDC on Polygon to 0x6a97...d68b
    OM->>TN: POST /api/v1/onramp/webhooks/onramp-money (ORDER_COMPLETED)
    TN->>TN: Verify Webhook Signature & Event Deduplication
    TN->>TN: Update Transaction status = "completed"
    TN-->>User: Balance updated & Multi-leg Remittance auto-triggered
```

---

## 2. Environment Configuration

All Onramp.money settings are managed via environment variables and loaded through `src/config/environment.js`:

| Variable | Type | Default / Example | Purpose |
| :--- | :---: | :--- | :--- |
| `ONRAMP_PROVIDER` | `string` | `onramp_money` | Active provider toggle (`onramp_money` or legacy `transak`) |
| `ONRAMP_MONEY_APP_ID` | `string` | `1` | Onramp.money Partner Application ID |
| `ONRAMP_MONEY_APP_SECRET` | `string` | `sandbox_test_secret` | Partner Secret Key for HMAC-SHA256 signing |
| `ONRAMP_MONEY_BASE_URL` | `string` | `https://onramp.money/main/buy` | Base URL for the hosted checkout widget |
| `ONRAMP_MONEY_API_BASE_URL` | `string` | `https://api-test.onramp.money` | Base URL for Onramp public rate & market API |
| `ONRAMP_MONEY_NETWORK` | `string` | `polygon` | Target blockchain network identifier |
| `ONRAMP_MONEY_COIN_CODE` | `string` | `usdc` | Cryptocurrency asset symbol |
| `ONRAMP_MONEY_CIRCLE_BLOCKCHAIN` | `string` | `MATIC-AMOY` | Circle wallet network that receives the minted USDC |

---

## 3. Cryptographic Signature Engine

To prevent client-side parameter tampering, Onramp.money requires an **HMAC-SHA256** signature over all query parameters.

### Canonicalization & Sorting Rules
1. Strip out null, undefined, and any preexisting `signature` keys.
2. Sort all parameter keys in **strict alphabetical order** (`a-z`).
3. URI-encode each key and value using `encodeURIComponent(String(value))`.
4. Join pairs with `&` (e.g. `appId=1&coinCode=usdc&...`).
5. Compute the HMAC-SHA256 digest using your `appSecret` formatted in **hexadecimal lowercase**.

### Reference Implementation
```javascript
const crypto = require("crypto");

function generateSignature(params, secret) {
  const cleanParams = Object.keys(params)
    .filter((k) => k !== "signature" && params[k] !== undefined && params[k] !== null)
    .sort()
    .reduce((acc, key) => {
      acc[key] = params[key];
      return acc;
    }, {});

  const serialized = Object.keys(cleanParams)
    .map((k) => `${k}=${encodeURIComponent(String(cleanParams[k]))}`)
    .join("&");

  return crypto
    .createHmac("sha256", secret)
    .update(serialized)
    .digest("hex");
}
```

---

## 4. API Endpoints Reference

### 4.1. Get Live Rate & Market Configurations
Fetches real-time cryptocurrency configurations, trading limits, and spot pricing against INR.

* **Method:** `GET`
* **Path:** `/onramp/api/v2/buy/public/allConfig`
* **Base URL:** `https://api-test.onramp.money` (Sandbox) or `https://api.onramp.money` (Prod)
* **Auth:** None (Public endpoint)

#### Response Excerpt (`200 OK`)
```json
{
  "status": 1,
  "code": 200,
  "data": {
    "allCoinConfig": {
      "usdc": {
        "coinId": 116,
        "coinName": "USD Coin",
        "balanceFloatPlaces": 2,
        "tradeFloatPlaces": 2,
        "networks": [3]
      }
    },
    "coinData": {
      "116": 94.478
    }
  }
}
```

#### Rate Calculation Formula:
$$\text{USDC Amount} = \frac{\text{Fiat Amount (INR)}}{\text{Price per USDC}} = \frac{1000}{94.478} \approx 10.5845\text{ USDC}$$

---

### 4.2. Hosted Onramp Checkout Widget
Renders the hosted, responsive UPI/IMPS checkout user interface with QR code and mobile verification.

* **Method:** `GET`
* **URL:** `https://onramp.money/main/buy`
* **Parameters (Query String):**

| Parameter | Type | Required | Description | Example |
| :--- | :---: | :---: | :--- | :--- |
| `appId` | `string` | Yes | Your Partner App ID | `1` |
| `walletAddress` | `string` | Yes | Destination Polygon Circle SCA address | `0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b` |
| `coinCode` | `string` | Yes | Target coin | `usdc` |
| `network` | `string` | Yes | Target network | `polygon` |
| `fiatAmount` | `number` | Yes | Fiat amount to deposit | `1000` |
| `fiatType` | `string` | Yes | Fiat currency code | `inr` |
| `orderId` | `string` | Yes | Unique order reference generated by Transnova | `tn_onramp_5dc19fef-...` |
| `userId` | `string` | No | Internal user ID | `6af7447211cf...` |
| `signature` | `string` | Yes | 64-character HMAC-SHA256 hex digest | `22867643e2da...` |

---

### 4.3. Transnova Backend: Start Onramp Session
Creates a pending transaction in MongoDB locked to the authenticated user's Circle SCA and returns the signed widget URL.

* **Method:** `POST`
* **Path:** `/api/v1/onramp/widget-url`
* **Headers:**
  - `Content-Type: application/json`
  - `Origin: http://localhost:3000`
  - `Authorization: Bearer <ID_TOKEN>` *(Use `demo_token` in sandbox mode)*

#### Request Body:
```json
{
  "walletId": "6af7447211cf3dedf8054b10",
  "fiatCurrency": "INR",
  "fiatAmount": 1000
}
```
*(Note: `walletId` can be the MongoDB `_id`, Circle UUID, or on-chain `0x` address).*

#### Response (`201 Created`):
```json
{
  "transaction": {
    "_id": "6b0bf5d299b5d430adf5d2d0",
    "reference": "tn_onramp_5dc19fef-bcf2-473c-9746-3be6c9e2b9b1",
    "user": "6af7447211cf3dedf8054b0f",
    "type": "payin",
    "asset": "USDC",
    "amount": { "$numberDecimal": "0" },
    "status": "pending",
    "destinationWallet": "6af7447211cf3dedf8054b10",
    "provider": "onramp_money",
    "sourceCurrency": "INR",
    "sourceAmount": { "$numberDecimal": "1000" },
    "destinationCurrency": "USDC",
    "metadata": { "network": "polygon" },
    "createdAt": "2026-11-29T09:25:00.000Z"
  },
  "widgetUrl": "https://onramp.money/main/buy?appId=1&walletAddress=0x6a97...&coinCode=usdc&network=polygon&fiatAmount=1000&fiatType=inr&orderId=tn_onramp_5dc19fef...&signature=2286..."
}
```

---

### 4.4. Onramp.money Webhook Receiver
Receives asynchronous status callbacks from Onramp.money when the user completes their UPI deposit.

* **Method:** `POST`
* **Path:** `/api/v1/onramp/webhooks/onramp-money`
* **Headers:**
  - `Content-Type: application/json`
  - `x-onramp-signature: <HMAC_SIGNATURE>` *(Required and verified with timing-safe comparison in every environment)*

#### Webhook Payload:
```json
{
  "eventId": "ORDER_COMPLETED",
  "webhookData": {
    "partnerOrderId": "tn_onramp_5dc19fef-bcf2-473c-9746-3be6c9e2b9b1",
    "id": "onramp_order_123",
    "fiatAmount": 1000,
    "fiatCurrency": "INR",
    "cryptoAmount": 10.5847,
    "coinCode": "USDC",
    "network": "polygon",
    "walletAddress": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "txHash": "0x8f3c7e92b8d41a7c3e5a2b1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d",
    "status": "completed"
  }
}
```

#### Event Mapping & Actions:

| Onramp `eventId` | Transnova Internal Status | Internal Progression |
| :--- | :--- | :--- |
| `ORDER_CREATED` | `pending` | Order recorded |
| `FIAT_DEPOSIT_RECEIVED` | `processing` | INR received via UPI |
| `TRADE_COMPLETED` / `ORDER_COMPLETED` / `transaction_successful` | `completed` | Credits USDC; triggers off-ramp leg if part of remittance |
| `ORDER_FAILED` / `TRADE_FAILED` / `transaction_failed` | `failed` | Order aborted |
| `ORDER_CANCELLED` / `ORDER_CANCELED` / `ORDER_EXPIRED` / `transaction_cancelled` | `cancelled` | Order cancelled or expired |

#### Transaction persistence

Onramp pay-in transactions store the provider order ID in `onrampOrderId`, the raw provider event in `onrampStatus`, and the normalized payment state in `onrampPaymentStatus` (`pending`, `processing`, `successful`, `failed`, or `cancelled`). The general transaction `status` maps `successful` to `completed`. Verified webhook event fingerprints are kept in `onrampWebhookEventIds` and atomically recorded with each state update to prevent concurrent replays from applying twice.

#### Webhook Response (`200 OK`):
```json
{
  "received": true,
  "status": "completed"
}
```

---

### 4.5. Get User Primary Wallet & Balance
Fetches the authenticated user's active Circle Smart Contract Account on Polygon Amoy, including available USDC balance and payment QR code.

* **Method:** `GET`
* **Path:** `/api/v1/wallets/me`
* **Headers:** `Authorization: Bearer <ID_TOKEN>` *(or `Bearer demo_token`)*

#### Response (`200 OK`):
```json
{
  "wallet": {
    "_id": "6af7447211cf3dedf8054b10",
    "user": "6af7447211cf3dedf8054b0f",
    "provider": "circle",
    "asset": "USDC",
    "network": "MATIC-AMOY",
    "address": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "circleWalletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
    "circleAddress": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "blockchain": "MATIC-AMOY",
    "availableBalance": { "$numberDecimal": "15.5847" },
    "status": "active",
    "accountType": "SCA"
  },
  "qr": {
    "address": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "blockchain": "MATIC-AMOY",
    "paymentUri": "ethereum:0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b@80002?symbol=USDC",
    "qrCodeDataUrl": "data:image/png;base64,..."
  }
}


## 5. Testing & Developer Tooling

### Postman Collection
Import the collection located at:  
📁 `postman/Onramp_Money_Transnova.postman_collection.json`

Features:
- **Request 0:** Auto-authenticates via `demo_token` and extracts wallet ID.
- **Request 1:** Live quote visualizer card.
- **Request 2:** Pre-request HMAC signature calculator with one-click browser launcher.
- **Request 3:** Starts backend onramp session.
- **Request 4:** Simulates payment completed webhook.
- **Request 5:** Validates credited balance.

### Command-Line Test Harnesses
* `node scripts/test-postman-flow.js` — Validates rate calculation, HMAC generator, and hosted checkout connectivity.
* `node scripts/create-test-wallet.js` — Creates a brand-new live Circle Smart Contract Account on Polygon Amoy.
* `npm test` — Executes all 11 test suites (102 tests).
