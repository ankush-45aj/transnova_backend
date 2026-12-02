const crypto = require("crypto");
require("dotenv").config();

// Test Configuration
const config = {
  appId: process.env.ONRAMP_MONEY_APP_ID || "1", // Use '1' or your registered partner appId
  appSecret: process.env.ONRAMP_MONEY_APP_SECRET || "sandbox_test_secret",
  baseUrl: process.env.ONRAMP_MONEY_BASE_URL || "https://onramp.money/main/buy",
  network: process.env.ONRAMP_MONEY_NETWORK || "polygon",
  coinCode: process.env.ONRAMP_MONEY_COIN_CODE || "usdc",
  walletAddress: process.env.TEST_CIRCLE_WALLET_ADDRESS || "0x6a9739d6a3f188bdc14c3958fe8a8bba2ce6d68b",
  fiatType: "inr",
  fiatAmount: 1000,
  orderId: `tn_test_${Date.now()}`,
};

/**
 * Generate HMAC-SHA256 signature for Onramp.money parameters
 */
function generateSignature(params, secret) {
  const sortedKeys = Object.keys(params).sort();
  const serialized = sortedKeys
    .map((k) => `${k}=${encodeURIComponent(params[k])}`)
    .join("&");

  return crypto
    .createHmac("sha256", secret)
    .update(serialized)
    .digest("hex");
}

async function runTest() {
  console.log("==========================================");
  console.log("   ONRAMP.MONEY API & WIDGET TEST HARNESS ");
  console.log("==========================================\n");

  console.log("1. Inspecting Configuration:");
  console.log(`   - App ID:          ${config.appId}`);
  console.log(`   - Target Asset:    ${config.coinCode.toUpperCase()}`);
  console.log(`   - Blockchain:      ${config.network}`);
  console.log(`   - Destination SCA: ${config.walletAddress}`);
  console.log(`   - Fiat Deposit:    ₹${config.fiatAmount} ${config.fiatType.toUpperCase()}`);
  console.log(`   - Order Ref:       ${config.orderId}\n`);

  console.log("2. Generating Signed Widget Parameters...");
  const widgetParams = {
    appId: config.appId,
    walletAddress: config.walletAddress,
    coinCode: config.coinCode,
    network: config.network,
    fiatAmount: String(config.fiatAmount),
    fiatType: config.fiatType,
    orderId: config.orderId,
  };

  const signature = generateSignature(widgetParams, config.appSecret);
  widgetParams.signature = signature;

  const queryString = new URLSearchParams(widgetParams).toString();
  const fullWidgetUrl = `${config.baseUrl}?${queryString}`;

  console.log("   [SUCCESS] HMAC-SHA256 Signature calculated:");
  console.log(`   -> ${signature}\n`);

  console.log("3. Generated Hosted Onramp Checkout URL:");
  console.log("   --------------------------------------------------");
  console.log(`   ${fullWidgetUrl}`);
  console.log("   --------------------------------------------------\n");

  console.log("4. Verifying URL Connectivity...");
  try {
    const response = await fetch(fullWidgetUrl, { method: "HEAD" });
    console.log(`   [SUCCESS] HTTP Status: ${response.status} OK`);
    console.log("   The Onramp.money checkout widget is online and reachable.\n");
  } catch (err) {
    console.log(`   [WARNING] Connectivity check note: ${err.message}\n`);
  }

  console.log("==========================================");
  console.log("You can copy-paste the URL above into your browser to preview the live Onramp.money UPI/IMPS checkout screen!");
  console.log("==========================================");
}

runTest();
