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

  useEffect(() => {
    if (!confirm.isSuccess || !txHash) return;
    void (async () => {
      await refetchCredit();
      setAmountHuman("");
      onWithdrawn?.(txHash);
    })();
  }, [confirm.isSuccess, txHash, refetchCredit, onWithdrawn]);

  let amountWei: bigint | undefined;
  try {
    amountWei = parseUnits((amountHuman || "0").trim(), 6);
  } catch {
    amountWei = undefined;
  }
  // 预留 1 个最小单位避免精度边界
  const maxWithdrawable = primaryCredit != null && primaryCredit > 0n ? primaryCredit : 0n;
  const amountOk =
    amountWei !== undefined && amountWei > 0n && amountWei <= maxWithdrawable;

  const waitingWallet = writePending && !txHash;
  const waitingReceipt = Boolean(txHash) && confirm.isPending;
  const disabled =
    !isConnected || !onSepolia || !amountOk || waitingWallet || waitingReceipt;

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
              if (!address || amountWei === undefined || !isAddress(dealerAddress)) return;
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

          {err ? <p className="text-sm text-red-400">{err}</p> : null}
          {writeErr ? <p className="text-sm text-red-400">{writeErr.message}</p> : null}
          {confirm.isError ? (
            <p className="text-sm text-red-400">
              {confirm.error?.message ?? "确认超时"}
            </p>
          ) : null}
          {confirm.isSuccess && txHash ? (
            <p className="text-sm text-emerald-400">
              已提交并确认：{txHash.slice(0, 12)}…
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
