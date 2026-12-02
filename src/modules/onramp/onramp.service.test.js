const environment = require("../../config/environment");
const Transaction = require("../transactions/transaction.model");
const Wallet = require("../wallets/wallet.model");
const transakService = require("../../integrations/transak/transak.service");
const onrampMoneyService = require("../../integrations/onramp-money/onramp-money.service");
const onrampService = require("./onramp.service");

jest.mock("../transactions/transaction.model");
jest.mock("../wallets/wallet.model");
jest.mock("../../integrations/transak/transak.service");
jest.mock("../../integrations/onramp-money/onramp-money.service");

describe("OnrampService", () => {
  const originalConfig = {
    transakNetwork: environment.transakNetwork,
    transakCircleBlockchain: environment.transakCircleBlockchain,
    transakApiKey: environment.transakApiKey,
    transakApiSecret: environment.transakApiSecret,
    transakReferrerDomain: environment.transakReferrerDomain,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    environment.onrampProvider = "transak";
    environment.transakNetwork = "polygon";
    environment.transakCircleBlockchain = "MATIC-AMOY";
    environment.transakApiKey = "test-api-key";
    environment.transakApiSecret = "test-api-secret";
    environment.transakReferrerDomain = "localhost:3000";
  });

  afterAll(() => {
    environment.transakNetwork = originalConfig.transakNetwork;
    environment.transakCircleBlockchain = originalConfig.transakCircleBlockchain;
    environment.transakApiKey = originalConfig.transakApiKey;
    environment.transakApiSecret = originalConfig.transakApiSecret;
    environment.transakReferrerDomain = originalConfig.transakReferrerDomain;
  });

  test("checks wallet ownership and persists a pending pay-in before returning the widget", async () => {
    const wallet = {
      _id: "wallet-record-id",
      blockchain: "MATIC-AMOY",
      circleAddress: "0xuserwallet",
    };
    const transaction = {
      _id: "transaction-id",
      status: "pending",
      save: jest.fn(),
    };
    Wallet.findOne.mockResolvedValue(wallet);
    Transaction.create.mockResolvedValue(transaction);
    transakService.createWidgetUrl.mockResolvedValue("https://global-stg.transak.com?sessionId=abc");

    const result = await onrampService.createWidgetOrder({
      userId: "owned-user-id",
      walletId: "wallet-record-id",
      fiatCurrency: "USD",
      fiatAmount: 25,
      userIp: "203.0.113.10",
    });

    expect(Wallet.findOne).toHaveBeenCalledWith({
      _id: "wallet-record-id",
      user: "owned-user-id",
      provider: "circle",
      status: "active",
      asset: "USDC",
    });
    expect(Transaction.create).toHaveBeenCalledWith(expect.objectContaining({
      user: "owned-user-id",
      type: "payin",
      provider: "transak",
      destinationWallet: "wallet-record-id",
      status: "pending",
      amount: "0",
    }));
    expect(transakService.createWidgetUrl).toHaveBeenCalledWith(expect.objectContaining({
      walletAddress: "0xuserwallet",
      fiatAmount: 25,
      userId: "owned-user-id",
    }));
    expect(result.widgetUrl).toContain("transak.com");
    expect(result.transaction).toBe(transaction);
  });

  test("does not create an order for a wallet not owned by the user", async () => {
    Wallet.findOne.mockResolvedValue(null);

    await expect(onrampService.createWidgetOrder({
      userId: "user-1",
      walletId: "another-users-wallet",
      fiatCurrency: "USD",
      fiatAmount: 25,
      userIp: "203.0.113.10",
    })).rejects.toMatchObject({ statusCode: 404 });

    expect(Transaction.create).not.toHaveBeenCalled();
    expect(transakService.createWidgetUrl).not.toHaveBeenCalled();
  });

  test("updates a transaction only after verifying a Transak completion webhook", async () => {
    const transaction = {
      reference: "tn_transak_test",
      provider: "transak",
      type: "payin",
      status: "pending",
      save: jest.fn(),
    };
    transakService.verifyWebhookData.mockResolvedValue({
      eventID: "ORDER_COMPLETED",
      webhookData: {
        id: "transak-order-id",
        partnerOrderId: "tn_transak_test",
        fiatAmount: 25,
        cryptoAmount: 23.4,
      },
    });
    Transaction.findOne.mockResolvedValue(transaction);

    const result = await onrampService.processWebhook({ data: "signed-jwt" });

    expect(transakService.verifyWebhookData).toHaveBeenCalledWith("signed-jwt");
    expect(Transaction.findOne).toHaveBeenCalledWith({
      reference: "tn_transak_test",
      provider: "transak",
      type: "payin",
    });
    expect(transaction.status).toBe("completed");
    expect(transaction.transakOrderId).toBe("transak-order-id");
    expect(transaction.sourceAmount).toBe("25");
    expect(transaction.amount).toBe("23.4");
    expect(transaction.usdcAmount).toBe("23.4");
    expect(transaction.save).toHaveBeenCalled();
    expect(result).toEqual({ received: true });
  });

  test("does not downgrade a terminal transaction for a late webhook", async () => {
    const transaction = {
      status: "completed",
      save: jest.fn(),
    };
    transakService.verifyWebhookData.mockResolvedValue({
      eventID: "ORDER_PROCESSING",
      webhookData: { partnerOrderId: "tn_transak_test" },
    });
    Transaction.findOne.mockResolvedValue(transaction);

    await onrampService.processWebhook({ data: "signed-jwt" });

    expect(transaction.status).toBe("completed");
    expect(transaction.save).not.toHaveBeenCalled();
  });

  test("requires a valid Onramp.money signature before looking up an order", async () => {
    onrampMoneyService.verifyWebhook.mockReturnValue(false);

    await expect(onrampService.processOnrampMoneyWebhook({
      eventId: "ORDER_COMPLETED",
      webhookData: { partnerOrderId: "tn_onramp_test" },
    }, {})).rejects.toMatchObject({ statusCode: 401 });

    expect(Transaction.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Transaction.findOne).not.toHaveBeenCalled();
  });

  test.each([
    ["ORDER_COMPLETED", "successful", "completed"],
    ["ORDER_FAILED", "failed", "failed"],
    ["ORDER_CANCELLED", "cancelled", "cancelled"],
  ])("maps Onramp.money %s to the persisted payment and transaction statuses", async (eventId, paymentStatus, transactionStatus) => {
    const transaction = { status: transactionStatus, remittanceId: null };
    const body = {
      eventId,
      webhookData: {
        partnerOrderId: "tn_onramp_test",
        id: "provider-order-id",
        fiatAmount: 1000,
        cryptoAmount: 10.5,
      },
    };
    onrampMoneyService.verifyWebhook.mockReturnValue(true);
    Transaction.findOneAndUpdate.mockResolvedValue(transaction);

    const result = await onrampService.processOnrampMoneyWebhook(body, {
      "x-onramp-signature": "valid-signature",
    });

    expect(onrampMoneyService.verifyWebhook).toHaveBeenCalledWith(body, "valid-signature");
    expect(Transaction.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: "tn_onramp_test",
        provider: "onramp_money",
        type: "payin",
        status: { $nin: ["completed", "failed", "cancelled"] },
        onrampWebhookEventIds: { $ne: expect.stringMatching(/^onramp:/) },
      }),
      {
        $set: {
          status: transactionStatus,
          onrampStatus: eventId,
          onrampPaymentStatus: paymentStatus,
          onrampOrderId: "provider-order-id",
          sourceAmount: "1000",
          amount: "10.5",
          usdcAmount: "10.5",
          destinationAmount: "10.5",
        },
        $addToSet: { onrampWebhookEventIds: expect.stringMatching(/^onramp:/) },
      },
      { new: true, runValidators: true }
    );
    expect(result).toEqual({ received: true, status: transactionStatus });
  });

  test("accepts the documented flat Onramp.money callback fields", async () => {
    const body = {
      event: "transaction_successful",
      orderId: "provider-order-id",
      merchantOrderId: "tn_onramp_test",
      status: "completed",
      fiatAmount: 1000,
      cryptoAmount: 11.24,
    };
    onrampMoneyService.verifyWebhook.mockReturnValue(true);
    Transaction.findOneAndUpdate.mockResolvedValue({ status: "completed" });

    await onrampService.processOnrampMoneyWebhook(body, {
      "x-onramp-signature": "valid-signature",
    });

    expect(Transaction.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: "tn_onramp_test",
        provider: "onramp_money",
        type: "payin",
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          onrampOrderId: "provider-order-id",
          onrampPaymentStatus: "successful",
          status: "completed",
        }),
      }),
      expect.any(Object)
    );
  });

  test("atomically records a verified event fingerprint and ignores its replay", async () => {
    const body = {
      eventId: "ORDER_PROCESSING",
      webhookData: { partnerOrderId: "tn_onramp_test", webhookId: "provider-event-1" },
    };
    const transaction = { status: "processing", onrampWebhookEventIds: [] };
    onrampMoneyService.verifyWebhook.mockReturnValue(true);
    Transaction.findOneAndUpdate.mockResolvedValueOnce(transaction).mockResolvedValueOnce(null);

    const firstResult = await onrampService.processOnrampMoneyWebhook(body, {
      "x-onramp-signature": "valid-signature",
    });
    const eventId = Transaction.findOneAndUpdate.mock.calls[0][0].onrampWebhookEventIds.$ne;
    transaction.onrampWebhookEventIds = [eventId];
    Transaction.findOne.mockResolvedValue(transaction);

    const replayResult = await onrampService.processOnrampMoneyWebhook(body, {
      "x-onramp-signature": "valid-signature",
    });

    expect(firstResult).toEqual({ received: true, status: "processing" });
    expect(replayResult).toEqual({ received: true, duplicate: true });
    expect(Transaction.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });
});
