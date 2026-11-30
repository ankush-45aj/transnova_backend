const crypto = require("crypto");
require("dotenv").config();
const circleService = require("../src/integrations/circle/circle.service");

async function main() {
  console.log("==========================================================");
  console.log("       CIRCLE DEVELOPER-CONTROLLED WALLET CREATION        ");
  console.log("==========================================================\n");

  const walletSetId = process.env.CIRCLE_WALLET_SET_ID;
  const blockchain = process.env.SANDBOX_BLOCKCHAIN || "MATIC-AMOY";
  const accountType = "SCA"; // Smart Contract Account (ERC-4337 Account Abstraction)

  console.log("Configuration:");
  console.log(`- Wallet Set ID: ${walletSetId}`);
  console.log(`- Blockchain:    ${blockchain}`);
  console.log(`- Account Type:  ${accountType}\n`);

  console.log("Calling Circle Developer-Controlled Wallets API to create wallet...");
  try {
    const result = await circleService.createWallet({
      walletSetId,
      accountType,
      blockchains: [blockchain],
    });

    console.log("\n==========================================================");
    console.log(" [SUCCESS] Circle Smart Contract Account (SCA) Created!   ");
    console.log("==========================================================");
    console.log(`Wallet ID:       ${result.walletId}`);
    console.log(`Address:         ${result.address}`);
    console.log(`Blockchain:      ${result.blockchain}`);
    console.log(`Account Type:    ${result.accountType}`);
    console.log(`State:           ${result.state}`);
    console.log("==========================================================\n");

    console.log("Fetching Initial Token Balances...");
    try {
      const balances = await circleService.getWalletTokenBalance(result.walletId);
      console.log("Balances:", JSON.stringify(balances, null, 2));
    } catch (balErr) {
      console.log(`Note on balance query: ${balErr.message}`);
    }

    console.log("\nPolygon Amoy Explorer URL:");
    console.log(`https://amoy.polygonscan.com/address/${result.address}`);

    console.log("\nCircle Web3 Services Console:");
    console.log(`https://console.circle.com/wallets/dev/wallet-sets/${walletSetId}`);
    console.log("==========================================================\n");
  } catch (error) {
    console.error("Circle Wallet Creation Failed:", error.message);
    if (error.response?.data) {
      console.error("Circle API Details:", JSON.stringify(error.response.data, null, 2));
    }
    process.exit(1);
  }
}

main();
