const mongoose = require("mongoose");
const QRCode = require("qrcode");
const User = require("../users/user.model");
const Wallet = require("./wallet.model");
const circleService = require("../../integrations/circle/circle.service");
const environment = require("../../config/environment");

class WalletService {
  /**
   * Create a Circle developer-controlled wallet for a user.
   */
  async createCircleWallet(userId, options = {}) {
    const user = await User.findById(userId);
    if (!user) {
      const error = new Error("User profile not found.");
      error.statusCode = 404;
      throw error;
    }

    // Check if user already has an active Circle wallet on this blockchain
    const blockchain = options.blockchains?.[0] || options.blockchain || environment.sandboxBlockchain;
    if (blockchain.toUpperCase() !== environment.sandboxBlockchain.toUpperCase()) {
      const error = new Error(`Phase 1 supports ${environment.sandboxBlockchain} wallets only.`);
      error.statusCode = 400;
      throw error;
    }
    const existingWallet = await Wallet.findOne({
      user: userId,
      provider: "circle",
      blockchain: blockchain,
      status: "active",
    });

    // A stable wallet is essential for QR payments. A caller cannot silently
    // create a second active wallet for the same user and blockchain.
    if (existingWallet) {
      return existingWallet;
    }

    const circleResult = await circleService.createWallet({
      accountType: options.accountType || "SCA",
      blockchains: [blockchain],
    });

    const wallet = await Wallet.create({
      user: userId,
      provider: "circle",
      providerWalletId: circleResult.walletId,
      circleWalletId: circleResult.walletId,
      circleAddress: circleResult.address,
      address: circleResult.address,
      asset: "USDC",
      network: blockchain,
      blockchain: blockchain,
      accountType: circleResult.accountType || "SCA",
      status: "active",
    });

    return wallet;
  }

  /**
   * Generate permanent QR code for a wallet's blockchain address.
   */
  async generateWalletQR(wallet) {
    const address = wallet.circleAddress || wallet.address;
    if (!address) {
      const error = new Error("Wallet does not have an on-chain address.");
      error.statusCode = 400;
      throw error;
    }

    const qrPayload = address;
    const chainIds = { "MATIC-AMOY": 80002, "POLYGON": 137, "MATIC": 137 };
    const chainId = chainIds[String(wallet.blockchain || wallet.network || "").toUpperCase()];
    const paymentUri = chainId ? `ethereum:${address}@${chainId}?symbol=USDC` : address;
    const qrCodeDataUrl = await QRCode.toDataURL(qrPayload, {
      errorCorrectionLevel: "H",
      margin: 2,
      width: 320,
      color: {
        dark: "#000000",
        light: "#FFFFFF",
      },
    });

    return {
      walletId: wallet._id,
      circleWalletId: wallet.circleWalletId || wallet.providerWalletId,
      address,
      blockchain: wallet.blockchain || wallet.network || "MATIC-AMOY",
      asset: wallet.asset || "USDC",
      qrPayload,
      paymentUri,
      qrCodeDataUrl,
    };
  }

  /**
   * Get primary wallet and permanent QR code for a user.
   */
  async getUserPrimaryWallet(userId) {
    let wallet = await Wallet.findOne({
      user: userId,
      provider: "circle",
      status: "active",
    });

    if (!wallet) {
      // Auto-provision if not yet created
      try {
        wallet = await this.createCircleWallet(userId, { blockchain: environment.sandboxBlockchain });
      } catch (err) {
        console.warn("Could not auto-provision wallet in getUserPrimaryWallet:", err.message);
      }
    }

    if (!wallet) {
      return null;
    }

    const qr = await this.generateWalletQR(wallet);
    return {
      wallet,
      qr,
    };
  }

  /**
   * Get wallet token balances and USDC internal token UUID from Circle.
   */
  async getWalletBalance(walletId, userId) {
    let wallet = null;
    if (mongoose.Types.ObjectId.isValid(walletId)) {
      wallet = await Wallet.findOne({
        _id: walletId,
        user: userId,
      });
    }

    if (!wallet) {
      wallet = await Wallet.findOne({
        $or: [
          { circleWalletId: walletId },
          { providerWalletId: walletId },
          { address: walletId },
          { circleAddress: walletId },
        ],
        user: userId,
      });
    }

    if (!wallet) {
      const error = new Error("Wallet not found or you do not have permission to view its balance.");
      error.statusCode = 404;
      throw error;
    }

    const targetCircleWalletId = wallet.circleWalletId || wallet.providerWalletId;
    if (!targetCircleWalletId) {
      const error = new Error("Wallet is not associated with an active Circle wallet ID.");
      error.statusCode = 400;
      throw error;
    }

    const balances = await circleService.getWalletTokenBalance(targetCircleWalletId);

    let usdcTokenId = null;
    let usdcAmount = "0";
    for (const item of balances) {
      const symbol = item.token?.symbol || item.symbol;
      const id = item.token?.id || item.id;
      if (symbol === "USDC" && id) {
        usdcTokenId = id;
        usdcAmount = item.amount || "0";
        break;
      }
    }

    try {
      wallet.availableBalance = mongoose.Types.Decimal128.fromString(String(usdcAmount));
      await wallet.save();
    } catch (_saveErr) {
      // Non-blocking cache update
    }

    return {
      walletId: targetCircleWalletId,
      balances,
      usdcTokenId,
    };
  }

  /**
   * Validate a destination blockchain address.
   */
  async validateAddress(address, blockchain = environment.sandboxBlockchain) {
    if (!address) {
      const error = new Error("Destination address is required.");
      error.statusCode = 400;
      throw error;
    }
    return circleService.validateAddress({ address, blockchain });
  }
}

module.exports = new WalletService();
