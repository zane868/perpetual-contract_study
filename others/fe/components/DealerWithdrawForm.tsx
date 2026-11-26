"use client";

import { useEffect, useMemo, useState } from "react";
import { formatUnits, isAddress, parseUnits } from "viem";
import {
  useAccount,
  useChainId,
  useReadContract,
  useSwitchChain,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";
import { sepolia } from "wagmi/chains";
import {
  metaNodeDealerAbi,
  resolveDealerAddress,
} from "@/lib/metanodeDealer";

const RECEIPT_TIMEOUT_MS = 180_000;

type Props = {
  onWithdrawn?: (txHash: `0x${string}`) => void;
  compact?: boolean;
};

/**
 * 链上保证金取款。
 *
 * 合约提供两种路径（见 src/libraries/Funding.sol）：
 *  - fastWithdraw：一步到账，默认启用（fastWithdrawDisabled=false）
 *  - requestWithdraw → 等时间锁 → executeWithdraw：两步
 *
 * 两者都会在 _withdraw 中做保证金安全检查（_isSolidIMSafe），
 * 有持仓时可能被拒（ACCOUNT_NOT_SAFE）。
 */
export default function DealerWithdrawForm({ onWithdrawn, compact }: Props) {
  const dealerAddress = resolveDealerAddress();

  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { switchChain, isPending: switchPending } = useSwitchChain();
  const onSepolia = chainId === sepolia.id;

  const [amountHuman, setAmountHuman] = useState("");
  const [err, setErr] = useState<string | null>(null);

  // 链上 credit（Dealer 视角，单位 1e6）
  const { data: credit, refetch: refetchCredit } = useReadContract({
    address: dealerAddress,
    abi: metaNodeDealerAbi,
    functionName: "getCreditOf",
    args: address ? [address] : undefined,
    chainId: sepolia.id,
    query: { enabled: Boolean(address && onSepolia), retry: 1 },
  });

  const primaryCredit = credit?.[0];
  const availableHuman = useMemo(() => {
    if (primaryCredit == null) return null;
    // 只有正余额可提
    if (primaryCredit <= 0n) return "0.00";
    return formatUnits(primaryCredit, 6);
  }, [primaryCredit]);

  const { writeContract, data: txHash, isPending: writePending, error: writeErr, reset: resetWrite } =
    useWriteContract();

  const confirm = useWaitForTransactionReceipt({
    hash: txHash,
    chainId: sepolia.id,
    timeout: RECEIPT_TIMEOUT_MS,
    query: { enabled: Boolean(txHash), retry: true, retryDelay: 2000 },
  });

  // 注意：useWaitForTransactionReceipt 在交易被 revert 时 isSuccess 仍为 true，
  // 必须额外检查 receipt.status。否则会把失败当成功。
  const receiptReverted =
    confirm.isSuccess && confirm.data?.status === "reverted";

  useEffect(() => {
    if (!confirm.isSuccess || !txHash) return;
    if (confirm.data?.status === "reverted") {
      setErr(
        "交易已在链上执行但被 revert（合约拒绝了本次取款）。" +
          "最常见原因：账户仍有持仓，提取后不满足初始保证金要求（ACCOUNT_NOT_SAFE）；" +
          "也可能金额超过可提额度。请先平仓或减少提取数量后重试。"
      );
      void refetchCredit();
      return;
    }
    void (async () => {
      await refetchCredit();
      setAmountHuman("");
      onWithdrawn?.(txHash);
    })();
  }, [confirm.isSuccess, confirm.data, txHash, refetchCredit, onWithdrawn]);

  // 提取钱包/合约错误里最有用的信息
  const explainError = (e: unknown): string => {
    if (!e) return "";
    const msg = e instanceof Error ? e.message : String(e);
    if (/ACCOUNT_NOT_SAFE/i.test(msg)) {
      return "账户不安全：有持仓时提取会导致保证金不足，请先平仓或减少提取金额。";
    }
    if (/WITHDRAW_INVALID/i.test(msg)) return "取款参数无效或被拒绝。";
    if (/FAST_WITHDRAW_NOT_ALLOWED/i.test(msg)) return "当前未开启快速取款。";
    if (/User rejected|user rejected|denied/i.test(msg)) return "你取消了钱包签名。";
    if (/insufficient funds/i.test(msg)) return "钱包 ETH 不足以支付 gas。";
    return msg;
  };
  const walletErrText = writeErr ? explainError(writeErr) : "";
  const confirmErrText = confirm.isError ? explainError(confirm.error) : "";

  let amountWei: bigint | undefined;
  try {
    amountWei = parseUnits((amountHuman || "0").trim(), 6);
  } catch {
    amountWei = undefined;
  }
  // 预留 1 个最小单位避免精度边界
  const maxWithdrawable = primaryCredit != null && primaryCredit > 0n ? primaryCredit : 0n;

  const waitingWallet = writePending && !txHash;
  const waitingReceipt = Boolean(txHash) && confirm.isPending;
  // 输入非法时按钮仍可点，以便点击后给出明确的失败原因，而不是静默灰掉
  const disabled =
    !isConnected || !onSepolia || waitingWallet || waitingReceipt;

  let btnLabel = "提取保证金";
  if (waitingWallet) btnLabel = "请在钱包中确认…";
  else if (waitingReceipt) btnLabel = "等待链上确认…";

  const shellClass = compact
    ? "space-y-3"
    : "space-y-3 rounded-xl border border-panelBorder bg-panel p-4";

  return (
    <div className={shellClass}>
      <div className="text-xs text-muted">
        Dealer 合约 <code className="break-all text-muted">{dealerAddress}</code>
      </div>

      {!isConnected ? (
        <p className="text-sm text-muted">连接钱包后可提取链上保证金。</p>
      ) : !onSepolia ? (
        <div className="space-y-2">
          <p className="text-sm text-amber-200">请切换到 Sepolia 网络。</p>
          <button
            type="button"
            disabled={switchPending}
            onClick={() => switchChain({ chainId: sepolia.id })}
            className="rounded-lg bg-[#B6F906] px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
          >
            切换到 Sepolia
          </button>
        </div>
      ) : (
        <>
          <div className="text-sm">
            <span className="text-muted">可提取（链上 credit） </span>
            <span className="font-mono text-white">
              {availableHuman == null ? "读取中…" : `${availableHuman} USDC`}
            </span>
          </div>

          {maxWithdrawable === 0n && availableHuman != null ? (
            <p className="text-xs text-amber-300">
              当前链上保证金为 0。先在上方「存入保证金」后再提取。
            </p>
          ) : null}

          <div className="space-y-1">
            <label className="text-xs text-muted">提取数量</label>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={amountHuman}
                onChange={(e) => setAmountHuman(e.target.value)}
                placeholder="1000"
                className="min-w-0 flex-1 rounded-lg border border-panelBorder bg-elevated px-3 py-2 font-mono text-sm text-white placeholder:text-muted"
              />
              <button
                type="button"
                disabled={maxWithdrawable === 0n}
                onClick={() => setAmountHuman(formatUnits(maxWithdrawable, 6))}
                className="shrink-0 rounded-lg border border-panelBorder px-3 py-2 text-xs text-muted hover:bg-panelBorder disabled:opacity-45"
              >
                最大
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setErr(null);
              if (!address || !isAddress(dealerAddress)) {
                setErr("地址无效，无法发起取款。");
                return;
              }
              if (amountWei === undefined || amountWei <= 0n) {
                setErr("请输入大于 0 的提取数量。");
                return;
              }
              if (amountWei > maxWithdrawable) {
                setErr(
                  `提取数量超过可提额度（${availableHuman ?? "0"} USDC）。`
                );
                return;
              }
              resetWrite();
              // fastWithdraw：一步到账，isInternal=false 表示真实转出 ERC20
              writeContract({
                address: dealerAddress,
                abi: metaNodeDealerAbi,
                functionName: "fastWithdraw",
                args: [address, address, amountWei, 0n, false, "0x"],
                chainId: sepolia.id,
              });
            }}
            className="w-full rounded-lg bg-amber-500 px-4 py-3 text-sm font-semibold text-black disabled:opacity-45"
          >
            {btnLabel}
          </button>

          <p className="text-xs leading-relaxed text-muted">
            调用 <code className="text-muted">MetaNodeDealer.fastWithdraw</code>
            ，USDC 从 Dealer 合约退回你的钱包。取款后会做保证金安全检查：
            若账户有持仓且提取后不满足初始保证金要求，交易会 revert。
          </p>

          {err ? (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3">
              <p className="text-xs font-semibold text-red-300">提取失败</p>
              <p className="mt-1 break-words text-xs leading-relaxed text-red-200">
                {err}
              </p>
            </div>
          ) : null}

          {walletErrText ? (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3">
              <p className="text-xs font-semibold text-red-300">钱包调用失败</p>
              <p className="mt-1 break-words text-xs leading-relaxed text-red-200">
                {walletErrText}
              </p>
            </div>
          ) : null}

          {confirmErrText ? (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3">
              <p className="text-xs font-semibold text-red-300">链上确认失败</p>
              <p className="mt-1 break-words text-xs leading-relaxed text-red-200">
                {confirmErrText}
              </p>
            </div>
          ) : null}

          {confirm.isSuccess && !receiptReverted && txHash ? (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3">
              <p className="text-xs font-semibold text-emerald-300">提取成功</p>
              <p className="mt-1 break-all font-mono text-xs text-emerald-200">
                {txHash}
              </p>
            </div>
          ) : null}

          {txHash ? (
            <a
              href={`https://sepolia.etherscan.io/tx/${txHash}`}
              target="_blank"
              rel="noreferrer"
              className="block text-xs text-[#B6F906] underline"
            >
              在 Etherscan 查看这笔交易 →
            </a>
          ) : null}
        </>
      )}
    </div>
  );
}
