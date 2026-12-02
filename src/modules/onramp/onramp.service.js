const crypto = require("crypto");
const mongoose = require("mongoose");
const net = require("net");
const environment = require("../../config/environment");
const Transaction = require("../transactions/transaction.model");
const Wallet = require("../wallets/wallet.model");
const User = require("../users/user.model");
const transakService = require("../../integrations/transak/transak.service");
const onrampMoneyService = require("../../integrations/onramp-money/onramp-money.service");

const webhookStatus = {
  ORDER_CREATED: "pending",
  ORDER_PAYMENT_VERIFYING: "processing",
  ORDER_PROCESSING: "processing",
  ORDER_COMPLETED: "completed",
  ORDER_FAILED: "failed",
  ORDER_REFUNDED: "cancelled",
  ORDER_EXPIRED: "cancelled",
};

const onrampWebhookPaymentStatus = {
  ORDER_CREATED: "pending",
  ORDER_PAYMENT_VERIFYING: "processing",
  ORDER_PROCESSING: "processing",
  TRADE_PROCESSING: "processing",
  FIAT_DEPOSIT_RECEIVED: "processing",
  ORDER_COMPLETED: "successful",
  TRADE_COMPLETED: "successful",
  COMPLETED: "successful",
  SUCCESS: "successful",
  SUCCESSFUL: "successful",
  TRANSACTION_COMPLETED: "successful",
  TRANSACTION_SUCCESS: "successful",
  TRANSACTION_SUCCESSFUL: "successful",
  PAYMENT_SUCCESS: "successful",
  PAYMENT_SUCCESSFUL: "successful",
  ORDER_FAILED: "failed",
  TRADE_FAILED: "failed",
  FAILED: "failed",
  TRANSACTION_FAILED: "failed",
  PAYMENT_FAILED: "failed",
  ORDER_CANCELLED: "cancelled",
  ORDER_CANCELED: "cancelled",
  CANCELLED: "cancelled",
  CANCELED: "cancelled",
  TRANSACTION_CANCELLED: "cancelled",
  TRANSACTION_CANCELED: "cancelled",
  PAYMENT_CANCELLED: "cancelled",
  PAYMENT_CANCELED: "cancelled",
  ORDER_REFUNDED: "cancelled",
  ORDER_EXPIRED: "cancelled",
};

const transactionStatusByPaymentStatus = {
  pending: "pending",
  processing: "processing",
  successful: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

const stableWebhookValue = (value) => {
  if (Array.isArray(value)) {
    return `[${value.map(stableWebhookValue).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((key) => key !== "signature")
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableWebhookValue(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const getOnrampWebhookEventId = (body, webhookData) => {
  const providerEventId = webhookData.webhookId
    || webhookData.notificationId
    || body.webhookId
    || body.notificationId
    || body.eventUid;
  const source = providerEventId
    ? `id:${String(providerEventId)}`
    : `payload:${stableWebhookValue(body)}`;

  return `onramp:${crypto.createHash("sha256").update(source).digest("hex")}`;
};

const isPositiveAmount = (value) => value !== undefined
  && value !== null
  && String(value).trim() !== ""
  && Number.isFinite(Number(value))
  && Number(value) > 0;

const firstString = (...values) => values.find((value) => typeof value === "string" && value.trim());

const isTransnovaReference = (value) => typeof value === "string" && value.startsWith("tn_");

const getOrderLookup = (body, webhookData) => {
  const partnerReference = [
    webhookData.partnerOrderId,
    webhookData.reference,
    webhookData.merchantOrderId,
    body.partnerOrderId,
    body.reference,
    body.merchantOrderId,
    webhookData.orderId,
    body.orderId,
  ].find(isTransnovaReference);

  if (partnerReference) {
    return { reference: partnerReference };
  }

  const providerOrderId = firstString(
    webhookData.id,
    webhookData.onrampOrderId,
    body.onrampOrderId,
    webhookData.orderId,
    body.orderId
  );
  return providerOrderId ? { onrampOrderId: providerOrderId } : null;
};

class OnrampService {
  async createWidgetOrder({ userId, walletId, fiatCurrency, fiatAmount, userIp, remittanceId }) {
    const activeProvider = environment.onrampProvider || "onramp_money";
    const clientIp = (userIp && net.isIP(userIp)) ? userIp : (process.env.NODE_ENV !== "production" ? "127.0.0.1" : userIp);

    if (activeProvider === "transak") {
      if (!net.isIP(clientIp)) {
        const error = new Error("A valid client IP address is required to start a Transak session.");
        error.statusCode = 400;
        throw error;
      }
      transakService.assertConfigured();
      if (!environment.transakCircleBlockchain) {
        const error = new Error("Transak Circle blockchain configuration is required.");
        error.statusCode = 503;
        throw error;
      }
    } else {
      onrampMoneyService.assertConfigured();
    }

    if (environment.requireKycForMoneyMovement) {
      const user = await User.findById(userId);
      if (!user || user.kycStatus !== "verified") {
        const error = new Error("A verified KYC profile is required to start an on-ramp.");
        error.statusCode = 403;
        throw error;
      }
    }

    let wallet = await Wallet.findOne({
      _id: walletId,
      user: userId,
      provider: "circle",
      status: "active",
      asset: "USDC",
    }).catch(() => null);

    if (!wallet) {
      wallet = await Wallet.findOne({
        $or: [
          { circleWalletId: walletId },
          { providerWalletId: walletId },
          { circleAddress: walletId },
          { address: walletId },
        ],
        user: userId,
        provider: "circle",
        status: "active",
        asset: "USDC",
      });
    }
    if (!wallet) {
      const error = new Error("Active USDC Circle wallet not found for this user.");
      error.statusCode = 404;
      throw error;
    }

    const expectedBlockchain = (activeProvider === "transak"
      ? environment.transakCircleBlockchain
      : (environment.onrampMoneyCircleBlockchain || environment.sandboxBlockchain)
    ).toLowerCase();

    const walletBlockchain = (wallet.blockchain || wallet.network || "").toLowerCase();
    if (walletBlockchain !== expectedBlockchain) {
      const providerLabel = activeProvider === "transak" ? "Transak" : "Onramp.money";
      const error = new Error(`The selected Circle wallet is not on the configured ${providerLabel} receiving blockchain.`);
      error.statusCode = 400;
      throw error;
    }

    const walletAddress = wallet.circleAddress || wallet.address;
    if (!walletAddress) {
      const error = new Error("The selected wallet has no receiving address.");
      error.statusCode = 400;
      throw error;
    }

    const reference = activeProvider === "onramp_money"
      ? `tn_onramp_${crypto.randomUUID()}`
      : `tn_transak_${crypto.randomUUID()}`;

    const transaction = await Transaction.create({
      reference,
      user: userId,
      type: "payin",
      asset: "USDC",
      amount: "0",
      status: "pending",
      ...(activeProvider === "onramp_money" ? { onrampPaymentStatus: "pending" } : {}),
      destinationWallet: wallet._id,
      provider: activeProvider,
      sourceCurrency: fiatCurrency,
      sourceAmount: String(fiatAmount),
      destinationCurrency: "USDC",
      remittanceId: remittanceId || undefined,
      metadata: {
        network: activeProvider === "onramp_money"
          ? environment.onrampMoneyNetwork
          : environment.transakNetwork,
      },
    });

    try {
      let widgetUrl;
      if (activeProvider === "onramp_money") {
        widgetUrl = await onrampMoneyService.createWidgetUrl({
          walletAddress,
          fiatCurrency,
          fiatAmount,
          reference,
          userId,
        });
      } else {
        widgetUrl = await transakService.createWidgetUrl({
          userIp: clientIp,
          walletAddress,
          fiatCurrency,
          fiatAmount,
          reference,
          userId,
        });
      }

      return { transaction, widgetUrl };
    } catch (error) {
      transaction.status = "failed";
      transaction.error = { message: error.message };
      await transaction.save();
      throw error;
    }
  }

  /**
   * Process incoming Transak webhook
   */
  async processWebhook(body) {
    const claims = await transakService.verifyWebhookData(body?.data);
    const webhookData = claims.webhookData;
    const eventId = claims.eventID;
    const reference = webhookData?.partnerOrderId;
    const status = webhookStatus[eventId];

    if (!reference || typeof reference !== "string" || !status) {
      const error = new Error("Transak webhook is missing a recognized order reference or event.");
      error.statusCode = 400;
      throw error;
    }

    const transaction = await Transaction.findOne({
      reference,
      provider: "transak",
      type: "payin",
    });
    if (!transaction) {
      const error = new Error("Transak order reference was not found.");
      error.statusCode = 404;
      throw error;
    }

    // Deduplication check: ignore replayed event IDs
    if (transaction.processedWebhookEvents && transaction.processedWebhookEvents.includes(eventId)) {
      return { received: true, duplicate: true };
    }

    const isTerminal = ["completed", "failed", "cancelled"].includes(transaction.status);
    if (!isTerminal) {
      transaction.status = status;
      transaction.transakStatus = eventId;
      if (webhookData.id) transaction.transakOrderId = String(webhookData.id);
      if (webhookData.fiatAmount !== undefined && Number.isFinite(Number(webhookData.fiatAmount))
        && Number(webhookData.fiatAmount) > 0) {
        transaction.sourceAmount = String(webhookData.fiatAmount);
      }
      if (webhookData.cryptoAmount !== undefined && Number.isFinite(Number(webhookData.cryptoAmount))
        && Number(webhookData.cryptoAmount) > 0) {
        transaction.amount = String(webhookData.cryptoAmount);
        transaction.usdcAmount = String(webhookData.cryptoAmount);
        transaction.destinationAmount = String(webhookData.cryptoAmount);
      }
      if (!transaction.processedWebhookEvents) {
        transaction.processedWebhookEvents = [];
      }
      transaction.processedWebhookEvents.push(eventId);
      await transaction.save();

      // Trigger multi-leg remittance progression if linked
      if (status === "completed" && transaction.remittanceId) {
        try {
          const remittanceService = require("../remittance/remittance.service");
          await remittanceService.onOnrampCompleted(transaction);
        } catch (pipelineErr) {
          console.error("Remittance pipeline progression error:", pipelineErr.message);
        }
      }
    }

    return { received: true };
  }

  /**
   * Process incoming Onramp.money webhook
   */
  async processOnrampMoneyWebhook(body, headers = {}) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      const error = new Error("Invalid Onramp.money webhook payload.");
      error.statusCode = 400;
      throw error;
    }

    const signature = headers["x-onramp-signature"] || headers.signature || body.signature;
    if (!signature || !onrampMoneyService.verifyWebhook(body, signature)) {
      const error = new Error("Missing or invalid Onramp.money webhook signature.");
      error.statusCode = 401;
      throw error;
    }

    const nestedWebhookData = body.webhookData || body.data;
    const webhookData = nestedWebhookData && typeof nestedWebhookData === "object" && !Array.isArray(nestedWebhookData)
      ? nestedWebhookData
      : body;
    const eventType = firstString(body.eventId, body.event, body.type, webhookData.status)?.trim().toUpperCase();
    const paymentStatus = eventType && onrampWebhookPaymentStatus[eventType];
    if (!paymentStatus) {
      const error = new Error("Onramp.money webhook has an unrecognized payment status.");
      error.statusCode = 400;
      throw error;
    }

    const orderLookup = getOrderLookup(body, webhookData);
    if (!orderLookup) {
      const error = new Error("Onramp.money webhook is missing a recognized order reference.");
      error.statusCode = 400;
      throw error;
    }

    const transactionLookup = {
      ...orderLookup,
      provider: "onramp_money",
      type: "payin",
    };
    const eventId = getOnrampWebhookEventId(body, webhookData);
    const updateFields = {
      status: transactionStatusByPaymentStatus[paymentStatus],
      onrampStatus: eventType,
      onrampPaymentStatus: paymentStatus,
    };
    const onrampOrderId = [
      webhookData.id,
      webhookData.onrampOrderId,
      webhookData.orderId,
      body.onrampOrderId,
      body.orderId,
    ].find((value) => typeof value === "string" && value.trim() && !isTransnovaReference(value));
    if (onrampOrderId) updateFields.onrampOrderId = onrampOrderId;
    if (isPositiveAmount(webhookData.fiatAmount)) {
      updateFields.sourceAmount = String(webhookData.fiatAmount);
    }
    if (isPositiveAmount(webhookData.cryptoAmount)) {
      updateFields.amount = String(webhookData.cryptoAmount);
      updateFields.usdcAmount = String(webhookData.cryptoAmount);
      updateFields.destinationAmount = String(webhookData.cryptoAmount);
    }

    const transaction = await Transaction.findOneAndUpdate(
      {
        ...transactionLookup,
        status: { $nin: ["completed", "failed", "cancelled"] },
        onrampWebhookEventIds: { $ne: eventId },
      },
      {
        $set: updateFields,
        $addToSet: { onrampWebhookEventIds: eventId },
      },
      { new: true, runValidators: true }
    );

    if (!transaction) {
      const currentTransaction = await Transaction.findOne(transactionLookup);
      if (!currentTransaction) {
        const error = new Error("Onramp.money order was not found.");
        error.statusCode = 404;
        throw error;
      }

      if ((currentTransaction.onrampWebhookEventIds || []).includes(eventId)) {
        return { received: true, duplicate: true };
      }

      return {
        received: true,
        ignored: true,
        status: currentTransaction.status,
      };
    }

    if (paymentStatus === "successful" && transaction.remittanceId) {
      try {
        const remittanceService = require("../remittance/remittance.service");
        await remittanceService.onOnrampCompleted(transaction);
      } catch (pipelineErr) {
        console.error("Remittance pipeline progression error:", pipelineErr.message);
      }
    }

    return { received: true, status: transaction.status };
  }

  async getUserTransaction(transactionId, userId) {
    return Transaction.findOne({
      _id: transactionId,
      user: userId,
      type: "payin",
    });
  }
}

module.exports = new OnrampService();
