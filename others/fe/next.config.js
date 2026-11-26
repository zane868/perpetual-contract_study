/**
 * @type {import('next').NextConfig}
 *
 * 说明：依赖链 rainbowkit -> @wagmi/connectors -> @base-org/account -> @coinbase/cdp-sdk
 * 中，cdp-sdk 把 @x402/core|evm|svm|extensions 声明为 optional peerDependencies，
 * 但在 ESM 顶层直接 import（见 _esm/actions/x402/signX402Payment.js）。
 * 未安装时 Turbo/Turbopack 打包会报 Module not found。
 * 本项目不使用 Coinbase x402 支付能力，故将相关模块统一别名到空 stub。
 * 详见 lib/empty-x402.js。
 */
const X402_MODULES = [
  "@x402/core",
  "@x402/core/client",
  "@x402/evm",
  "@x402/evm/exact/client",
  "@x402/evm/upto/client",
  "@x402/svm",
  "@x402/svm/exact/client",
  "@x402/extensions",
];

const X402_STUB = "./lib/empty-x402.js";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  turbopack: {
    resolveAlias: Object.fromEntries(
      X402_MODULES.map((m) => [m, X402_STUB])
    ),
  },
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      ...Object.fromEntries(X402_MODULES.map((m) => [m, false])),
    };
    return config;
  },
};

module.exports = nextConfig;
