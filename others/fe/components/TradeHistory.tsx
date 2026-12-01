"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount } from "wagmi";
import {
  fetchMetanodeMarkets,
  fetchMetanodeOrder,
  fetchMetanodeOrders,
  fetchMetanodeTrades,
  type TradeRecordDTO,
} from "@/lib/metanode-api";
import { perpLabel, primePerpNames } from "@/lib/metanode-markets";
import { formatDateTime, formatNumber } from "@/lib/format";

type Props = {
  refreshKey?: number;
  embedded?: boolean;
};

const ETHERSCAN_TX = "https://sepolia.etherscan.io/tx/";
const PAGE_SIZE = 20;
const PAGE_SIZE_OWN_ORDERS = 100;
/** 并行补查单笔订单的并发上限 */
const LOOKUP_CONCURRENCY = 4;
const USDC_DECIMALS = 6;

/**
 * orderId → paperAmount 符号（1 买入/多，-1 卖出/空，0 未知）。
 * 模块级缓存，切换 tab 或刷新不重复查询。
 */
const orderSignCache = new Map<string, number>();

function paperSign(raw: string | undefined): number {
  try {
    const v = BigInt((raw ?? "").trim() || "0");
    if (v > 0n) return 1;
    if (v < 0n) return -1;
  } catch {
    /* 非法数字按未知处理 */
  }
  return 0;
}

function sameAddress(a: string | undefined, b: string): boolean {
  return (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
}

/** 手续费：1e6 USDC；库里为空串时返回 null（引擎未写入） */
function feeUsd(raw: string | undefined): number | null {
  const s = (raw ?? "").trim();
  if (!s || s === "0") return null;
  try {
    return Number(BigInt(s)) / 10 ** USDC_DECIMALS;
  } catch {
    return null;
  }
}

/** 成交价：price 为 1e6 USDC / paper，展示前换算成 USD */
function priceUsd(raw: string): number {
  try {
    return Number(BigInt(raw.trim() || "0")) / 10 ** USDC_DECIMALS;
  } catch {
    return 0;
  }
}

function paperSize(raw: string): number {
  try {
    return Number(BigInt(raw.trim() || "0")) / 1e18;
  } catch {
    return 0;
  }
}

async function resolveMissingSigns(orderIds: string[]) {
  const queue = [...new Set(orderIds)].filter(
    (id) => id && !orderSignCache.has(id)
  );
  const workers = Array.from(
    { length: Math.min(LOOKUP_CONCURRENCY, queue.length) },
    async () => {
      while (queue.length > 0) {
        const id = queue.shift();
        if (!id) break;
        try {
          const o = await fetchMetanodeOrder(id);
          orderSignCache.set(id, paperSign(o.paperAmount));
        } catch {
          // 查不到就不缓存，下次刷新再试
        }
      }
    }
  );
  await Promise.all(workers);
}

export default function TradeHistory({
  refreshKey = 0,
  embedded = false,
}: Props) {
  const { address, isConnected } = useAccount();
  const [trades, setTrades] = useState<TradeRecordDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!address || !isConnected) {
      setTrades([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const trader = address.trim();
      const [tradesResp, ownOrdersResp] = await Promise.all([
        fetchMetanodeTrades({ trader, page: 1, pageSize: PAGE_SIZE }),
        fetchMetanodeOrders(trader, {
          page: 1,
          pageSize: PAGE_SIZE_OWN_ORDERS,
        }).catch(() => null),
      ]);

      if (tradesResp.code !== 0) {
        setErr(tradesResp.message || "成交记录加载失败");
        setTrades([]);
        setTotal(0);
        return;
      }

      // 自己的订单先入缓存；用户身为自己那一侧的订单单，符号即买卖方向
      for (const o of ownOrdersResp?.orders ?? []) {
        orderSignCache.set(o.orderId, paperSign(o.paperAmount));
      }

      const rows = tradesResp.trades ?? [];
      // 用户是 taker 则看 taker 单，是 maker 则看 maker 单
      const missing = rows.map((t) =>
        sameAddress(t.taker, trader) ? t.takerOrderId : t.makerOrderId
      );
      await resolveMissingSigns(missing);

      setTrades(rows);
      setTotal(tradesResp.total ?? rows.length);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [address, isConnected]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // 市场名：权威名称覆盖静态表
  useEffect(() => {
    let cancelled = false;
    void fetchMetanodeMarkets()
      .then((resp) => {
        if (!cancelled && resp.code === 0) primePerpNames(resp.markets ?? []);
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const inner = (
    <>
      <div
        className={`flex items-center justify-between gap-2 ${embedded ? "px-2 pt-1" : "px-4 pt-3"}`}
      >
        <div className="flex items-center gap-3 text-[11px] text-subtle">
          {!embedded ? (
            <span className="panel-header border-0 p-0">MetaNode 成交</span>
          ) : (
            <span>成交明细</span>
          )}
          {isConnected ? (
            <span className="text-faint">
              共 {total} 笔{total > trades.length ? `（显示最近 ${trades.length} 笔）` : ""}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          disabled={loading || !isConnected}
          onClick={() => void load()}
          className="rounded-md border border-panelBorder px-2 py-1 text-[11px] text-subtle hover:bg-white/5 disabled:opacity-50"
        >
          {loading ? "刷新中…" : "刷新"}
        </button>
      </div>

      <div className="overflow-x-auto px-4 pb-4 pt-2 text-xs text-muted">
        {!isConnected ? (
          <p className="py-4 text-subtle">连接钱包后查看历史成交</p>
        ) : err ? (
          <p className="py-4 text-red-400">{err}</p>
        ) : trades.length === 0 ? (
          <p className="py-4 text-subtle">
            {loading ? "加载中…" : "暂无成交"}
          </p>
        ) : (
          <>
            <div className="grid min-w-[820px] grid-cols-7 items-center text-[11px] text-subtle">
              <span>时间(本地)</span>
              <span>市场</span>
              <span>方向</span>
              <span className="text-right">数量</span>
              <span className="text-right">价格(USDC)</span>
              <span className="text-right">手续费</span>
              <span className="text-right">交易</span>
            </div>
            <div className="mt-3 space-y-2">
              {trades.map((trade) => {
                const trader = address?.trim() ?? "";
                const isTaker = sameAddress(trade.taker, trader);
                const sideOrderId = isTaker
                  ? trade.takerOrderId
                  : trade.makerOrderId;
                const sign = orderSignCache.get(sideOrderId) ?? 0;
                const sideLabel =
                  sign > 0 ? "买入" : sign < 0 ? "卖出" : "—";
                const sideClass =
                  sign > 0
                    ? "text-buy"
                    : sign < 0
                      ? "text-sell"
                      : "text-faint";
                const fee = feeUsd(isTaker ? trade.takerFee : trade.makerFee);
                const absSize = Math.abs(paperSize(trade.paperAmount));
                return (
                  <div
                    key={trade.tradeId}
                    title={trade.tradeId}
                    className="grid min-w-[820px] grid-cols-7 items-center text-foreground"
                  >
                    <span className="font-mono text-subtle">
                      {formatDateTime(trade.createTime)}
                    </span>
                    <span>{perpLabel(trade.perp)}</span>
                    <span className="flex items-center gap-1">
                      <span className={sideClass}>{sideLabel}</span>
                      <span className="text-[10px] text-faint">
                        {isTaker ? "Taker" : "Maker"}
                      </span>
                    </span>
                    <span className="text-right font-mono">
                      {formatNumber(absSize, 4)}
                    </span>
                    <span className="text-right font-mono">
                      {formatNumber(priceUsd(trade.price), 2)}
                    </span>
                    <span className="text-right font-mono text-subtle">
                      {fee === null ? "—" : formatNumber(fee, 4)}
                    </span>
                    <span className="text-right">
                      {trade.txHash ? (
                        <a
                          href={`${ETHERSCAN_TX}${trade.txHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-accent hover:underline"
                        >
                          {trade.txHash.slice(0, 6)}…{trade.txHash.slice(-4)}
                          <span className="ml-0.5 text-faint">↗</span>
                        </a>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[10px] text-faint">
              方向按你在这笔成交中的角色判定（Taker 吃单 / Maker 挂单）；手续费为空表示撮合引擎未回写该字段。
            </p>
          </>
        )}
      </div>
    </>
  );

  if (embedded) return inner;

  return <div className="panel">{inner}</div>;
}
