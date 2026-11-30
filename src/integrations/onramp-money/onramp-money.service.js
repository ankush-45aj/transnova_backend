const environment = require("../../config/environment");
const onrampMoneyClient = require("./onramp-money.client");

/**
 * Onramp.money Service
 * Business logic layer for on-ramp session creation, configuration assertion,
 * and parameter validation.
 */
class OnrampMoneyService {
  /**
   * Asserts that all required Onramp.money credentials and network settings are configured.
   */
  assertConfigured() {
    if (!environment.onrampMoneyAppId || !environment.onrampMoneyAppSecret) {
      if (process.env.NODE_ENV !== "production") {
        return;
      }
      const error = new Error("Onramp.money appId and appSecret configuration are required.");
      error.statusCode = 503;
      throw error;
    }

    if (!environment.onrampMoneyNetwork || !environment.onrampMoneyCoinCode) {
      const error = new Error("Onramp.money asset and network configuration are required.");
      error.statusCode = 503;
      throw error;
    }
  }

  /**
   * Generates a signed hosted Onramp.money checkout widget URL.
   * @param {Object} params
   * @param {string} params.walletAddress - Destination Polygon/EVM smart contract account or EOA
   * @param {number|string} params.fiatAmount - Fiat currency amount to deposit
   * @param {string} [params.fiatCurrency="inr"] - Fiat currency ISO code (default "inr")
   * @param {string} params.reference - Unique order reference (e.g. tn_onramp_...)
   * @param {string} [params.userId] - Optional internal user identifier for tracking
   * @returns {Promise<string>} Fully signed widget checkout URL
   */
  async createWidgetUrl({ walletAddress, fiatAmount, fiatCurrency = "inr", reference, userId }) {
    this.assertConfigured();

    if (!walletAddress || typeof walletAddress !== "string") {
      const error = new Error("A valid destination wallet address is required.");
      error.statusCode = 400;
      throw error;
    }

    const parsedAmount = Number(fiatAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      const error = new Error("A positive fiat deposit amount is required.");
      error.statusCode = 400;
      throw error;
    }

    if (!reference || typeof reference !== "string") {
      const error = new Error("An order reference is required to create an Onramp.money widget session.");
      error.statusCode = 400;
      throw error;
    }

    const widgetParams = {
      appId: environment.onrampMoneyAppId,
      walletAddress,
      coinCode: (environment.onrampMoneyCoinCode || "usdc").toLowerCase(),
      network: (environment.onrampMoneyNetwork || "polygon").toLowerCase(),
      fiatAmount: String(parsedAmount),
      fiatType: (fiatCurrency || "inr").toLowerCase(),
      orderId: reference,
    };

    if (userId) {
      widgetParams.userId = String(userId);
    }

    return onrampMoneyClient.buildSignedWidgetUrl({
      baseUrl: environment.onrampMoneyBaseUrl,
      params: widgetParams,
      secret: environment.onrampMoneyAppSecret,
    });
  }

  /**
   * Validates webhook payload signature
   * @param {Record<string, any>} payload
   * @param {string} signature
   * @returns {boolean}
   */
  verifyWebhook(payload, signature) {
    return onrampMoneyClient.verifySignature(
      payload,
      signature,
      environment.onrampMoneyAppSecret
    );
  }
}

module.exports = new OnrampMoneyService();
