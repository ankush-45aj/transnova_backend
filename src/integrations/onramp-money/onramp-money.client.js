const crypto = require("crypto");
const environment = require("../../config/environment");

/**
 * Onramp.money Client
 * Handles cryptographic parameter canonicalization, HMAC-SHA256 signature generation,
 * signature verification, and secure widget URL formulation.
 */

const requestJson = async (url, options = {}) => {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      body.message || `Onramp.money request failed with status ${response.status}.`
    );
    error.statusCode = response.status >= 500 ? 502 : response.status;
    error.details = body;
    throw error;
  }

  return body;
};

/**
 * Alphabetically sorts object keys and computes HMAC-SHA256 signature.
 * @param {Record<string, any>} params - Key-value map of checkout parameters
 * @param {string} secret - Onramp.money partner application secret
 * @returns {string} Hexadecimal HMAC-SHA256 digest
 */
const generateSignature = (params, secret) => {
  if (!secret || typeof secret !== "string") {
    const error = new Error("Onramp.money app secret is required to generate signature.");
    error.statusCode = 500;
    throw error;
  }

  if (!params || typeof params !== "object") {
    const error = new Error("Invalid parameters provided for signature generation.");
    error.statusCode = 400;
    throw error;
  }

  // Filter out undefined, null, or existing signature key, then sort alphabetically
  const cleanParams = Object.keys(params)
    .filter((k) => k !== "signature" && params[k] !== undefined && params[k] !== null)
    .sort()
    .reduce((acc, key) => {
      acc[key] = params[key];
      return acc;
    }, {});

  const serialized = Object.keys(cleanParams)
    .map((k) => `${k}=${encodeURIComponent(String(cleanParams[k]))}`)
    .join("&");

  return crypto
    .createHmac("sha256", secret)
    .update(serialized)
    .digest("hex");
};

/**
 * Validates an incoming signature against parameter payload using timing-safe comparison.
 * @param {Record<string, any>} params - Parameter payload
 * @param {string} receivedSignature - Signature received in webhook or callback
 * @param {string} secret - Onramp.money partner application secret
 * @returns {boolean} True if signature matches
 */
const verifySignature = (params, receivedSignature, secret) => {
  if (!receivedSignature || typeof receivedSignature !== "string") {
    return false;
  }

  try {
    const expectedSignature = generateSignature(params, secret);
    const expectedBuf = Buffer.from(expectedSignature, "utf8");
    const receivedBuf = Buffer.from(receivedSignature, "utf8");

    if (expectedBuf.length !== receivedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, receivedBuf);
  } catch (_err) {
    return false;
  }
};

/**
 * Builds the fully qualified, signed Onramp.money checkout widget URL.
 * @param {Object} options
 * @param {string} [options.baseUrl] - Base widget URL (defaults to environment setting)
 * @param {Record<string, any>} options.params - Widget parameters
 * @param {string} [options.secret] - App secret (defaults to environment setting)
 * @returns {string} Fully signed widget URL
 */
const buildSignedWidgetUrl = ({ baseUrl, params, secret }) => {
  const url = (baseUrl || environment.onrampMoneyBaseUrl || "https://onramp.money/main/buy").replace(/\/$/, "");
  const appSecret = secret || environment.onrampMoneyAppSecret;

  if (!appSecret) {
    const error = new Error("Onramp.money app secret is not configured.");
    error.statusCode = 503;
    throw error;
  }

  const signature = generateSignature(params, appSecret);
  const queryParams = { ...params, signature };

  const queryString = new URLSearchParams(
    Object.entries(queryParams).reduce((acc, [k, v]) => {
      if (v !== undefined && v !== null) {
        acc[k] = String(v);
      }
      return acc;
    }, {})
  ).toString();

  return `${url}?${queryString}`;
};

module.exports = {
  requestJson,
  generateSignature,
  verifySignature,
  buildSignedWidgetUrl,
};
