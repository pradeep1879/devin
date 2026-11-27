import { generateKeyPairSync } from "node:crypto";

const key = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
}).privateKey;

process.env.BETTER_AUTH_SECRET = "test-secret-that-is-long-enough-for-better-auth";
process.env.GITHUB_APP_ID = "12345";
process.env.GITHUB_CLIENT_ID = "Iv1.test-client";
process.env.GITHUB_CLIENT_SECRET = "test-client-secret";
process.env.GITHUB_PRIVATE_KEY = key;
process.env.GITHUB_APP_SLUG = "test-app";
