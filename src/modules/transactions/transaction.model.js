const mongoose = require("mongoose");

const transactionSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: ["payin", "wallet_transfer", "offramp"], required: true },
    asset: { type: String, required: true, uppercase: true, default: "USDC" },
    amount: { type: mongoose.Schema.Types.Decimal128, required: true },
    status: { type: String, enum: ["created", "pending", "processing", "completed", "failed", "cancelled", "simulated"], default: "created" },
    isSimulation: { type: Boolean, default: false, index: true },
    // Client-supplied idempotency key. Reusing the same key for the same operation
    // must return the original transaction instead of sending funds twice.
    idempotencyKey: { type: String, trim: true, sparse: true },
    remittanceId: { type: mongoose.Schema.Types.ObjectId, ref: "Remittance", sparse: true, index: true },
    processedWebhookEvents: [{ type: String }],
    sourceWallet: { type: mongoose.Schema.Types.ObjectId, ref: "Wallet" },
    destinationWallet: { type: mongoose.Schema.Types.ObjectId, ref: "Wallet" },
    provider: { type: String, default: "placeholder" },
    providerTransactionId: { type: String, sparse: true, index: true },
    sourceCurrency: { type: String, uppercase: true },
    sourceAmount: { type: mongoose.Schema.Types.Decimal128 },
    usdcAmount: { type: mongoose.Schema.Types.Decimal128 },
    destinationCurrency: { type: String, uppercase: true },
    destinationAmount: { type: mongoose.Schema.Types.Decimal128 },
    circleWalletId: { type: String },
    circleTransactionId: { type: String, sparse: true, index: true },
    circleTxHash: { type: String },
    circleStatus: { type: String },
    crossmintPaymentMethodId: { type: String },
    crossmintOrderId: { type: String, sparse: true, index: true },
    crossmintStatus: { type: String },
    transakOrderId: { type: String, sparse: true, index: true },
    transakStatus: { type: String },
    onrampOrderId: { type: String, sparse: true, index: true },
    onrampStatus: { type: String },
    onrampPaymentStatus: {
      type: String,
      enum: ["pending", "processing", "successful", "failed", "cancelled"],
    },
    onrampWebhookEventIds: { type: [String], default: [] },
    error: { type: mongoose.Schema.Types.Mixed },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

transactionSchema.index(
  { user: 1, type: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: "string" },
    },
  }
);

module.exports = mongoose.model("Transaction", transactionSchema);
