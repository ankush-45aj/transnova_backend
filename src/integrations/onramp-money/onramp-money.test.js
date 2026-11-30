const crypto = require("crypto");
const environment = require("../../config/environment");
const onrampMoneyClient = require("./onramp-money.client");
const onrampMoneyService = require("./onramp-money.service");

describe("Onramp.money Integration Suite (Person 1 Core)", () => {
  const testSecret = "test_onramp_secret_key_12345";
  const sampleParams = {
    appId: "1",
    walletAddress: "0x2300303cd2a7119795276c267c105567fd403cb3",
    coinCode: "usdc",
    network: "polygon",
    fiatAmount: "1000",
    fiatType: "inr",
    orderId: "tn_test_order_001",
  };

  describe("OnrampMoneyClient - HMAC Signature Engine", () => {
    test("generates expected deterministic HMAC-SHA256 signature for sorted parameters", () => {
      const signature = onrampMoneyClient.generateSignature(sampleParams, testSecret);
      expect(typeof signature).toBe("string");
      expect(signature).toHaveLength(64); // SHA256 hex is 64 characters

      // Verify that changing key insertion order produces identical signature
      const rearrangedParams = {
        orderId: "tn_test_order_001",
        fiatType: "inr",
        network: "polygon",
        appId: "1",
        coinCode: "usdc",
        fiatAmount: "1000",
        walletAddress: "0x2300303cd2a7119795276c267c105567fd403cb3",
      };
      const signature2 = onrampMoneyClient.generateSignature(rearrangedParams, testSecret);
      expect(signature).toBe(signature2);
    });

    test("filters out null, undefined, and preexisting signature fields", () => {
      const dirtyParams = {
        ...sampleParams,
        signature: "old_signature_to_ignore",
        emptyField: undefined,
        nullField: null,
      };
      const signature = onrampMoneyClient.generateSignature(dirtyParams, testSecret);
      const cleanSignature = onrampMoneyClient.generateSignature(sampleParams, testSecret);
      expect(signature).toBe(cleanSignature);
    });

    test("throws an error if secret is missing", () => {
      expect(() => {
        onrampMoneyClient.generateSignature(sampleParams, "");
      }).toThrow("Onramp.money app secret is required to generate signature.");
    });

    test("verifies valid signatures with timing-safe comparison", () => {
      const signature = onrampMoneyClient.generateSignature(sampleParams, testSecret);
      const isValid = onrampMoneyClient.verifySignature(sampleParams, signature, testSecret);
      expect(isValid).toBe(true);
    });

    test("rejects invalid or tampered signatures", () => {
      const signature = onrampMoneyClient.generateSignature(sampleParams, testSecret);
      const tamperedParams = { ...sampleParams, fiatAmount: "5000" };
      const isValid = onrampMoneyClient.verifySignature(tamperedParams, signature, testSecret);
      expect(isValid).toBe(false);

      expect(onrampMoneyClient.verifySignature(sampleParams, "invalid_sig", testSecret)).toBe(false);
      expect(onrampMoneyClient.verifySignature(sampleParams, null, testSecret)).toBe(false);
    });

    test("builds full signed widget URL", () => {
      const widgetUrl = onrampMoneyClient.buildSignedWidgetUrl({
        baseUrl: "https://onramp.money/main/buy",
        params: sampleParams,
        secret: testSecret,
      });

      expect(widgetUrl).toContain("https://onramp.money/main/buy?");
      expect(widgetUrl).toContain("walletAddress=0x2300303cd2a7119795276c267c105567fd403cb3");
      expect(widgetUrl).toContain("coinCode=usdc");
      expect(widgetUrl).toContain("network=polygon");
      expect(widgetUrl).toContain("signature=");
    });
  });

  describe("OnrampMoneyService", () => {
    beforeEach(() => {
      environment.onrampMoneyAppId = "1";
      environment.onrampMoneyAppSecret = testSecret;
      environment.onrampMoneyNetwork = "polygon";
      environment.onrampMoneyCoinCode = "usdc";
      environment.onrampMoneyBaseUrl = "https://onramp.money/main/buy";
    });

    test("createWidgetUrl succeeds with valid parameters", async () => {
      const url = await onrampMoneyService.createWidgetUrl({
        walletAddress: "0x2300303cd2a7119795276c267c105567fd403cb3",
        fiatAmount: 1500,
        fiatCurrency: "INR",
        reference: "tn_order_999",
      });

      expect(url).toBeDefined();
      expect(url).toContain("https://onramp.money/main/buy");
      expect(url).toContain("fiatAmount=1500");
      expect(url).toContain("fiatType=inr");
      expect(url).toContain("orderId=tn_order_999");
      expect(url).toContain("signature=");
    });

    test("createWidgetUrl rejects invalid wallet address", async () => {
      await expect(
        onrampMoneyService.createWidgetUrl({
          walletAddress: "",
          fiatAmount: 1000,
          reference: "ref_1",
        })
      ).rejects.toThrow("A valid destination wallet address is required.");
    });

    test("createWidgetUrl rejects non-positive or invalid fiat amounts", async () => {
      await expect(
        onrampMoneyService.createWidgetUrl({
          walletAddress: "0x2300303cd2a7119795276c267c105567fd403cb3",
          fiatAmount: -50,
          reference: "ref_1",
        })
      ).rejects.toThrow("A positive fiat deposit amount is required.");

      await expect(
        onrampMoneyService.createWidgetUrl({
          walletAddress: "0x2300303cd2a7119795276c267c105567fd403cb3",
          fiatAmount: "abc",
          reference: "ref_1",
        })
      ).rejects.toThrow("A positive fiat deposit amount is required.");
    });

    test("createWidgetUrl rejects missing reference", async () => {
      await expect(
        onrampMoneyService.createWidgetUrl({
          walletAddress: "0x2300303cd2a7119795276c267c105567fd403cb3",
          fiatAmount: 1000,
          reference: "",
        })
      ).rejects.toThrow("An order reference is required to create an Onramp.money widget session.");
    });

    test("verifyWebhook correctly validates signature", () => {
      const signature = onrampMoneyClient.generateSignature(sampleParams, testSecret);
      const result = onrampMoneyService.verifyWebhook(sampleParams, signature);
      expect(result).toBe(true);
    });
  });
});
