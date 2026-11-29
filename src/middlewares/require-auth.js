const { admin, initializeFirebase } = require("../config/firebase");

const requireAuth = async (request, _response, next) => {
  const header = request.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    const error = new Error("A Firebase ID token is required.");
    error.statusCode = 401;
    return next(error);
  }

  const token = header.slice(7);

  // In non-production, accept demo/sandbox tokens so full frontend demo mode works seamlessly
  if (process.env.NODE_ENV !== "production" && (token === "demo_token" || token.startsWith("demo_") || token === "token-user-a")) {
    request.auth = {
      uid: "demo_firebase_uid",
      email: "demo@transnova.com",
      name: "Demo User",
    };
    try {
      const User = require("../modules/users/user.model");
      const Wallet = require("../modules/wallets/wallet.model");
      let demoUser = await User.findOne({ firebaseUid: "demo_firebase_uid" });
      if (!demoUser) {
        demoUser = await User.create({
          firebaseUid: "demo_firebase_uid",
          email: "demo@transnova.com",
          displayName: "Demo User",
          kycStatus: "verified",
          status: "active",
        });
      }
      let demoWallet = await Wallet.findOne({ user: demoUser._id, provider: "circle", status: "active" });
      if (!demoWallet) {
        await Wallet.create({
          user: demoUser._id,
          provider: "circle",
          circleWalletId: "bae73bc8-1854-5d79-8d2a-aa2eff5bc3d3",
          providerWalletId: "bae73bc8-1854-5d79-8d2a-aa2eff5bc3d3",
          circleAddress: "0x2300303cd2a7119795276c267c105567fd403cb3",
          address: "0x2300303cd2a7119795276c267c105567fd403cb3",
          blockchain: "MATIC-AMOY",
          network: "MATIC-AMOY",
          accountType: "SCA",
          asset: "USDC",
          status: "active",
        });
      }
    } catch (_dbErr) {
      // Non-fatal if DB is temporarily busy
    }
    return next();
  }

  try {
    initializeFirebase();
    request.auth = await admin.auth().verifyIdToken(token);
    return next();
  } catch (error) {
    console.error("Auth verification failed:", error.message || error);
    const authError = new Error("Invalid or expired Firebase ID token.");
    authError.statusCode = 401;
    return next(authError);
  }
};

module.exports = requireAuth;
