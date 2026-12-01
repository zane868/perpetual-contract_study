"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import {
  fetchMetanodeMarkets,
  fetchMetanodeOrders,
  postCancelMetanodeOrder,
  type OrderDTO,
} from "@/lib/metanode-api";
import { perpLabel, primePerpNames } from "@/lib/metanode-markets";
import { formatDateTime, formatNumber } from "@/lib/format";

type Props = {
  refreshKey?: number;
  embedded?: boolean;
};

type StatusFilter = "active" | "all";

/** 后端 model.OrderStatus*：0 待处理 / 1 部分成交 / 2 完全成交 / 3 已取消 */
const ORDER_STATUS: Record<number, { label: string; className: string }> = {
  0: { label: "待处理", className: "text-accent" },
  1: { label: "部分成交", className: "text-amber-300" },
  2: { label: "完全成交", className: "text-subtle" },
  3: { label: "已取消", className: "text-faint" },
};

/** 未完成 = 待处理 + 部分成交。后端 status 只支持单值，多状态需客户端过滤。 */
const ACTIVE_STATUSES: number[] = [0, 1];
/** 后端 ListOrdersLogic 会把 pageSize 截到 100 */
const PAGE_SIZE = 100;

const GRID =
  "grid min-w-[860px] grid-cols-8 items-center";

function paperSize(raw: string | undefined): number {
  try {
    return Number(BigInt((raw ?? "").trim() || "0")) / 1e18;
  } catch {
    return 0;
  }
}

/** 限价 = |credit|/|paper|；credit 是 1e6 USDC，paper 是 1e18 */
function limitPriceUsd(order: OrderDTO): number {
  const absPaper = Math.abs(paperSize(order.paperAmount));
  if (absPaper === 0) return 0;
  let absCredit = 0;
  try {
    absCredit = Math.abs(Number(BigInt(order.creditAmount.trim() || "0"))) / 1e6;
  } catch {
    return 0;
  }
  return absCredit / absPaper;
}

export default function OpenOrders({ refreshKey = 0, embedded = false }: Props) {
  const { address, isConnected } = useAccount();
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<StatusFilter>("active");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** 正在取消的 orderId，用于禁用按钮并显示「取消中…」 */
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  /** 待确认取消的 orderId：取消不可逆，需要再点一次「确认取消?」 */
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!address || !isConnected) {
      setOrders([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const trader = address.trim();
      // 后端 status 只支持单值；「未完成」= 待处理(0) + 部分成交(1)，分两次查询合并，
      // 避免一页 100 条被已成交/已取消的单据挤占而漏掉挂单。
      const responses =
        filter === "active"
          ? await Promise.all(
              ACTIVE_STATUSES.map((status) =>
                fetchMetanodeOrders(trader, {
                  status,
                  page: 1,
                  pageSize: PAGE_SIZE,
                })
              )
            )
          : [
              await fetchMetanodeOrders(trader, {
                page: 1,
                pageSize: PAGE_SIZE,
              }),
            ];

      const failed = responses.find((r) => r.code !== 0);
      if (failed) {
        setErr(failed.message || "委托加载失败");
        setOrders([]);
        setTotal(0);
        return;
      }
      const rows = responses
        .flatMap((r) => r.orders ?? [])
        .sort((a, b) => b.createTime - a.createTime);
      setOrders(rows);
      setTotal(responses.reduce((sum, r) => sum + (r.total ?? 0), 0));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [address, isConnected, filter]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const handleCancel = async (order: OrderDTO) => {
    if (!address) return;
    if (confirmId !== order.orderId) {
      // 第一次点击只进入确认态，5 秒后自动放弃
      setConfirmId(order.orderId);
      window.setTimeout(() => {
        setConfirmId((cur) => (cur === order.orderId ? null : cur));
      }, 5000);
      return;
    }
    setConfirmId(null);
    setCancellingId(order.orderId);
    setErr(null);
    try {
      const resp = await postCancelMetanodeOrder(order.orderId, address.trim());
      if (resp.code !== 0) {
        // 409：撮合引擎已把该单吃进成交流程，内存中已不可撤
        // 400：已完全成交  404：订单不存在
        setErr(
          `${resp.message || `取消失败`}（code=${resp.code}）`
        );
        return;
      }
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setCancellingId(null);
    }
  };

  // 市场名：用 /api/v1/markets 的权威名称覆盖静态表；失败则退回静态表/地址前缀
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

  const countHint = useMemo(() => {
    if (!isConnected) return null;
    return filter === "active" ? `${orders.length} 个未完成` : `共 ${total} 笔`;
  }, [filter, isConnected, orders.length, total]);

  const inner = (
    <>
      <div
        className={`flex items-center justify-between gap-2 ${embedded ? "px-2 pt-1" : "px-4 pt-3"}`}
      >
        <div className="flex items-center gap-3 text-[11px] text-subtle">
          {!embedded ? (
            <span className="panel-header border-0 p-0">MetaNode 委托</span>
          ) : (
            <span>限价委托</span>
          )}
          {countHint ? <span className="text-faint">{countHint}</span> : null}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex overflow-hidden rounded-md border border-panelBorder text-[11px]">
            {(
              [
                ["active", "未完成"],
                ["all", "全部"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2 py-1 ${
                  filter === key
                    ? "bg-white/10 text-foreground"
                    : "text-subtle hover:bg-white/5"
                }`}
              >
                {label}
              </button>
            ))}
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
      </div>

      <div className="overflow-x-auto px-4 pb-4 pt-2 text-xs text-muted">
        {!isConnected ? (
          <p className="py-4 text-subtle">连接钱包后查看当前委托</p>
        ) : err ? (
          <p className="py-4 text-red-400">{err}</p>
        ) : orders.length === 0 ? (
          <p className="py-4 text-subtle">{loading ? "加载中…" : "暂无委托"}</p>
        ) : (
          <>
            <div className={`${GRID} text-[11px] text-subtle`}>
              <span>时间(本地)</span>
              <span>市场</span>
              <span>方向</span>
              <span className="text-right">数量</span>
              <span className="text-right">价格(USDC)</span>
              <span className="text-right">已成交/总量</span>
              <span className="text-right">状态</span>
              <span className="text-right">操作</span>
            </div>
            <div className="mt-3 space-y-2">
              {orders.map((order) => {
                const size = paperSize(order.paperAmount);
                const isBuy = size > 0;
                const absSize = Math.abs(size);
                const filled = paperSize(order.filledAmount);
                const fillPct = absSize > 0 ? filled / absSize : 0;
                const status = ORDER_STATUS[order.status] ?? {
                  label: `未知(${order.status})`,
                  className: "text-faint",
                };
                return (
                  <div
                    key={order.orderId}
                    title={order.orderId}
                    className={`${GRID} text-foreground`}
                  >
                    <span className="font-mono text-subtle">
                      {formatDateTime(order.createTime)}
                    </span>
                    <span>{perpLabel(order.perp)}</span>
                    <span className={isBuy ? "text-buy" : "text-sell"}>
                      {isBuy ? "买入" : "卖出"}
                    </span>
                    <span className="text-right font-mono">
                      {formatNumber(absSize, 4)}
                    </span>
                    <span className="text-right font-mono">
                      {formatNumber(limitPriceUsd(order), 2)}
                    </span>
                    <span className="text-right font-mono">
                      {formatNumber(filled, 4)} / {formatNumber(absSize, 4)}
                      <span className="ml-1 text-faint">
                        ({formatNumber(fillPct * 100, 0)}%)
                      </span>
                    </span>
                    <span className={`text-right ${status.className}`}>
                      {status.label}
                    </span>
                    <span className="text-right">
                      {ACTIVE_STATUSES.includes(order.status) ? (
                        <button
                          type="button"
                          disabled={cancellingId === order.orderId}
                          onClick={() => void handleCancel(order)}
                          className={`rounded border px-2 py-1 text-[11px] disabled:opacity-50 ${
                            confirmId === order.orderId
                              ? "border-sell text-sell hover:bg-sell/10"
                              : "border-panelBorder text-subtle hover:bg-white/5"
                          }`}
                        >
                          {cancellingId === order.orderId
                            ? "取消中…"
                            : confirmId === order.orderId
                              ? "确认取消?"
                              : "取消"}
                        </button>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );

  if (embedded) return inner;

  return <div className="panel">{inner}</div>;
}
