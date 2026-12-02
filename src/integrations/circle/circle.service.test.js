jest.mock("./circle.client", () => ({ getCircleClient: jest.fn() }));

const { getCircleClient } = require("./circle.client");
const circleService = require("./circle.service");

describe("Circle service SDK contract", () => {
  const client = {
    getWalletTokenBalance: jest.fn(),
    estimateTransferFee: jest.fn(),
    createTransaction: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    getCircleClient.mockReturnValue(client);
  });

  test("uses the Circle SDK's required id field when reading a wallet balance", async () => {
    client.getWalletTokenBalance.mockResolvedValue({ data: { tokenBalances: [] } });

    await circleService.getWalletTokenBalance("circle-wallet-id");

    expect(client.getWalletTokenBalance).toHaveBeenCalledWith({
      id: "circle-wallet-id",
      includeAll: true,
    });
  });

  test("uses the Circle SDK's singular amount field when estimating a fee", async () => {
    client.estimateTransferFee.mockResolvedValue({ data: { low: {} } });

    await circleService.estimateTransferFee({
      walletId: "circle-wallet-id",
      tokenId: "usdc-token-id",
      destinationAddress: "0x1111111111111111111111111111111111111111",
      amount: ["1.25"],
    });

    expect(client.estimateTransferFee).toHaveBeenCalledWith({
      walletId: "circle-wallet-id",
      tokenId: "usdc-token-id",
      destinationAddress: "0x1111111111111111111111111111111111111111",
      amount: ["1.25"],
    });
  });

  test("accepts the PR's amounts alias and sends it as the SDK's singular amount field", async () => {
    client.estimateTransferFee.mockResolvedValue({ data: { low: {} } });

    await circleService.estimateTransferFee({
      walletId: "circle-wallet-id",
      tokenId: "usdc-token-id",
      destinationAddress: "0x1111111111111111111111111111111111111111",
      amounts: ["1.25"],
    });

    expect(client.estimateTransferFee).toHaveBeenCalledWith({
      walletId: "circle-wallet-id",
      tokenId: "usdc-token-id",
      destinationAddress: "0x1111111111111111111111111111111111111111",
      amount: ["1.25"],
    });
  });

  test("sends a transfer amount using the Circle SDK contract", async () => {
    client.createTransaction.mockResolvedValue({ data: { id: "circle-transaction-id" } });

    await circleService.executeUsdcTransfer({
      walletId: "circle-wallet-id",
      tokenId: "usdc-token-id",
      destinationAddress: "0x1111111111111111111111111111111111111111",
      amount: 1.25,
    });

    expect(client.createTransaction).toHaveBeenCalledWith(expect.objectContaining({
      walletId: "circle-wallet-id",
      tokenId: "usdc-token-id",
      destinationAddress: "0x1111111111111111111111111111111111111111",
      amount: ["1.25"],
      fee: {
        type: "level",
        config: { feeLevel: "MEDIUM" },
      },
    }));
    expect(client.createTransaction.mock.calls[0][0]).not.toHaveProperty("amounts");
  });

  test("reports an unfunded wallet as a client error", async () => {
    client.getWalletTokenBalance.mockResolvedValue({ data: { tokenBalances: [] } });

    await expect(circleService.extractUsdcTokenId("circle-wallet-id"))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("Fund the sandbox wallet") });
  });
});
