# Transnova API Endpoints Reference

This document provides a concise reference of all Transnova API endpoints, stating only the **Method**, **URL**, **JSON Input**, and **JSON Output**.

Base URL: `http://localhost:5001` (Local) / `https://<your-render-url>.onrender.com` (Staging)

---

## 1. User & Wallet Sync

### `POST /api/v1/auth/sync`
Sync user from Firebase and auto-provision a Circle Polygon Amoy smart wallet with QR code.

**Headers:**
```http
Authorization: Bearer <FIREBASE_TOKEN_OR_demo_token>
Content-Type: application/json
```

**JSON Input:**
```json
{
  "displayName": "Demo User"
}
```

**JSON Output (200 OK):**
```json
{
  "user": {
    "_id": "6af7447211cf3dedf8054b0f",
    "email": "demo@transnova.com",
    "displayName": "Demo User",
    "createdAt": "2026-11-29T09:00:00.000Z"
  },
  "wallet": {
    "_id": "6af7447211cf3dedf8054b10",
    "user": "6af7447211cf3dedf8054b0f",
    "provider": "circle",
    "asset": "USDC",
    "blockchain": "MATIC-AMOY",
    "address": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "circleWalletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
    "accountType": "SCA",
    "status": "active"
  },
  "qr": {
    "walletId": "6af7447211cf3dedf8054b10",
    "circleWalletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
    "address": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "blockchain": "MATIC-AMOY",
    "asset": "USDC",
    "qrPayload": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "paymentUri": "ethereum:0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b@80002?symbol=USDC",
    "qrCodeDataUrl": "data:image/png;base64,iVBORw0KGgo..."
  }
}
```

---

## 2. Wallet & Balance

### `GET /api/v1/wallets/me`
Retrieve user's active Circle smart wallet and QR code.

**Headers:**
```http
Authorization: Bearer <TOKEN>
```

**JSON Input:**
*(None - GET request)*

**JSON Output (200 OK):**
```json
{
  "wallet": {
    "_id": "6af7447211cf3dedf8054b10",
    "user": "6af7447211cf3dedf8054b0f",
    "provider": "circle",
    "asset": "USDC",
    "blockchain": "MATIC-AMOY",
    "address": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "circleWalletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
    "accountType": "SCA",
    "status": "active"
  },
  "qr": {
    "walletId": "6af7447211cf3dedf8054b10",
    "circleWalletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
    "address": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
    "paymentUri": "ethereum:0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b@80002?symbol=USDC",
    "qrCodeDataUrl": "data:image/png;base64,iVBORw0KGgo..."
  }
}
```

---

### `GET /api/v1/wallets/:walletId/balance`
Retrieve live token balances from Circle.

**Headers:**
```http
Authorization: Bearer <TOKEN>
```

**JSON Input:**
*(Path parameter: `:walletId` can be MongoDB `_id` or Circle UUID)*

**JSON Output (200 OK):**
```json
{
  "walletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
  "balances": [
    {
      "token": {
        "id": "e832697e-a89e-5f4a-9214-722129c546db",
        "blockchain": "MATIC-AMOY",
        "symbol": "USDC",
        "decimals": 6
      },
      "amount": "10.500000"
    }
  ]
}
```

---

## 3. UPI to USDC Conversion (Onramp.money)

### `GET https://api.onramp.money/onramp/api/v2/common/coin-all-config`
Get available coins, networks, and minimum trade limits.

**Headers:**
*(Public GET - no auth required)*

**JSON Input:**
*(None)*

**JSON Output (200 OK):**
```json
{
  "status": 1,
  "code": 200,
  "data": {
    "allCoinConfig": {
      "usdc": {
        "coinId": 4,
        "coinName": "USD Coin",
        "minimumTradeAmount": 100,
        "networks": ["polygon", "matic", "ethereum"]
      }
    }
  }
}
```

---

### `GET https://api.onramp.money/onramp/api/v2/common/transaction/rate?coinCode=usdc&fiatAmount=1000&fiatType=1&network=polygon`
Get real-time live INR to USDC conversion rate and fee breakdown.

**Headers:**
*(Public GET)*

**JSON Input (Query Parameters):**
- `coinCode`: `usdc`
- `fiatAmount`: `1000` (in INR)
- `fiatType`: `1` (1 = INR)
- `network`: `polygon`

**JSON Output (200 OK):**
```json
{
  "status": 1,
  "code": 200,
  "data": {
    "coinAmount": 11.24,
    "fiatAmount": 1000,
    "fee": 15,
    "rate": 88.96,
    "coinCode": "usdc",
    "network": "polygon"
  }
}
```

---

### `POST /api/v1/onramp/widget-url`
Initiates UPI to USDC conversion. Returns transaction reference and signed hosted UPI checkout URL.

**Headers:**
```http
Authorization: Bearer <TOKEN>
Content-Type: application/json
Origin: http://localhost:5173
```

**JSON Input:**
```json
{
  "walletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
  "fiatAmount": 1000,
  "fiatCurrency": "INR"
}
```
*(Note: `walletId` accepts MongoDB `_id`, Circle UUID, or on-chain address `0x...`)*

**JSON Output (201 Created):**
```json
{
  "transaction": {
    "_id": "6b0bee9299b5d430adf5d2ce",
    "reference": "tn_onramp_money_9cd9b449-d659-42c3-bb75-18b628e6bf02",
    "user": "6af7447211cf3dedf8054b0f",
    "destinationWallet": "6af7447211cf3dedf8054b10",
    "provider": "onramp_money",
    "type": "payin",
    "asset": "USDC",
    "sourceCurrency": "INR",
    "sourceAmount": {
      "$numberDecimal": "1000"
    },
    "destinationCurrency": "USDC",
    "status": "pending",
    "createdAt": "2026-11-29T10:00:00.000Z"
  },
  "widgetUrl": "https://onramp.money/main/buy?appId=241103&walletAddress=0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b&fiatType=1&fiatAmount=1000&coinCode=usdc&network=polygon&paymentMethod=1&hash=4c8793540232df6ff09a1ff02a9cf297d286d52541a54687d9a1f26792b0fa13"
}
```

---

### `POST /api/v1/onramp/webhooks/onramp-money`
Webhook endpoint receiving UPI payment confirmation and on-chain USDC settlement from Onramp.money.

**Headers:**
```http
Content-Type: application/json
X-ONRAMP-SIGNATURE: <HMAC_SHA256_HEX>
```

**JSON Input:**
```json
{
  "event": "transaction_successful",
  "orderId": "ORD_1701234567890",
  "merchantOrderId": "tn_onramp_money_9cd9b449-d659-42c3-bb75-18b628e6bf02",
  "status": "completed",
  "fiatAmount": 1000,
  "fiatType": "INR",
  "cryptoAmount": 11.24,
  "coinCode": "USDC",
  "network": "polygon",
  "walletAddress": "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
  "txHash": "0x5c72b1...3f12"
}
```

**JSON Output (200 OK):**
```json
{
  "success": true,
  "transactionId": "6b0bee9299b5d430adf5d2ce",
  "reference": "tn_onramp_money_9cd9b449-d659-42c3-bb75-18b628e6bf02",
  "status": "completed",
  "cryptoAmount": 11.24,
  "txHash": "0x5c72b1...3f12"
}
```

---

### `GET /api/v1/onramp/transactions/:transactionId`
Check status of an on-ramp transaction.

**Headers:**
```http
Authorization: Bearer <TOKEN>
```

**JSON Input:**
*(Path parameter: `:transactionId`)*

**JSON Output (200 OK):**
```json
{
  "transaction": {
    "_id": "6b0bee9299b5d430adf5d2ce",
    "reference": "tn_onramp_money_9cd9b449-d659-42c3-bb75-18b628e6bf02",
    "provider": "onramp_money",
    "status": "completed",
    "sourceCurrency": "INR",
    "sourceAmount": "1000",
    "destinationCurrency": "USDC",
    "amount": "11.24",
    "onrampOrderId": "ORD_1701234567890",
    "onrampPaymentStatus": "successful",
    "updatedAt": "2026-11-29T10:05:00.000Z"
  }
}
```

---

## 4. Circle USDC Transfers (Between Wallets / Users)

### `POST /api/v1/transactions/estimate-fee`
Estimate network and processing fee before transferring USDC.

**Headers:**
```http
Authorization: Bearer <TOKEN>
Content-Type: application/json
```

**JSON Input:**
```json
{
  "walletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
  "destinationAddress": "0x2300303cd2a7119795276c267c105567fd403cb3",
  "amount": 5.0
}
```

**JSON Output (200 OK):**
```json
{
  "estimatedFee": "0.005",
  "currency": "MATIC",
  "estimatedUsd": "0.01",
  "destinationAddress": "0x2300303cd2a7119795276c267c105567fd403cb3"
}
```

---

### `POST /api/v1/transactions/transfer-circle`
Execute USDC transfer from sender Circle SCA to recipient address or email.

**Headers:**
```http
Authorization: Bearer <TOKEN>
Content-Type: application/json
```

**JSON Input:**
```json
{
  "walletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
  "destinationAddress": "0x2300303cd2a7119795276c267c105567fd403cb3",
  "amount": 5.0
}
```

**JSON Output (200 OK):**
```json
{
  "message": "Circle transfer submitted.",
  "challengeId": null,
  "transaction": {
    "_id": "6b0bf10099b5d430adf5d2cf",
    "reference": "tn_circ_8e3c1a2f",
    "type": "wallet_transfer",
    "asset": "USDC",
    "amount": {
      "$numberDecimal": "5"
    },
    "status": "pending",
    "circleTransactionId": "d34d6342-9f33-4670-8ca1-4eb2e3a1ec4e"
  }
}
```

---

## 5. End-to-End Remittance (INR UPI -> USDC -> USD Bank)

### `POST /api/v1/remittance/initiate`
Starts complete multi-leg cross-border transfer.

**Headers:**
```http
Authorization: Bearer <TOKEN>
Content-Type: application/json
```

**JSON Input:**
```json
{
  "walletId": "7a455cf2-d734-5c62-bbcc-c92b1bb40d27",
  "senderCurrency": "INR",
  "senderAmount": 1000,
  "recipientCurrency": "USD",
  "recipientPaymentMethodId": "pm_bank_ach_12345"
}
```

**JSON Output (201 Created):**
```json
{
  "message": "Remittance initiated successfully.",
  "remittance": {
    "_id": "6b0bf20099b5d430adf5d2d0",
    "status": "pending_onramp",
    "senderCurrency": "INR",
    "senderAmount": 1000,
    "recipientCurrency": "USD",
    "estimatedRecipientAmount": 11.10,
    "currentLeg": "onramp"
  },
  "widgetUrl": "https://onramp.money/main/buy?appId=241103&walletAddress=0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b&fiatType=1&fiatAmount=1000&coinCode=usdc&network=polygon&paymentMethod=1&hash=..."
}
```

---

### `GET /api/v1/remittance/:remittanceId`
Check status and pipeline stages of a cross-border remittance.

**Headers:**
```http
Authorization: Bearer <TOKEN>
```

**JSON Input:**
*(Path parameter: `:remittanceId`)*

**JSON Output (200 OK):**
```json
{
  "remittance": {
    "_id": "6b0bf20099b5d430adf5d2d0",
    "status": "processing_offramp",
    "senderCurrency": "INR",
    "senderAmount": 1000,
    "recipientCurrency": "USD",
    "pipeline": {
      "onramp": {
        "status": "completed",
        "provider": "onramp_money",
        "cryptoAmount": 11.24
      },
      "transfer": {
        "status": "completed"
      },
      "offramp": {
        "status": "in_progress",
        "provider": "crossmint"
      }
    }
  }
}
```
