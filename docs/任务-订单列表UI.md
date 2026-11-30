# 任务：为前端加「当前委托」和「历史成交」UI

> 交接文档。在**新 session** 中按此执行。

## 背景

前端 `TradePage.tsx` 底部 tab 栏有「当前仓位 / 当前委托 / 历史成交」三个标签，但：
- 「当前仓位」有实现（`components/Positions.tsx`）
- 「当前委托」「历史成交」**只是静态文字，点了没反应**

后端和 API 客户端都已完成，只差前端组件。

## 现状核实

| 层 | 状态 | 位置 |
|---|---|---|
| 数据库 `orders` / `trades` 表 | ✅ | PostgreSQL `metanode` 库 |
| 后端 `GET /api/v1/orders` | ✅ | `handler/routes.go:149` |
| 后端 `GET /api/v1/trades` | ✅ | `handler/routes.go:192` |
| 前端 `fetchMetanodeOrders()` | ✅ | `lib/metanode-api.ts:575` |
| 前端 `fetchMetanodeTrades()` | ✅ | `lib/metanode-api.ts` 末尾 |
| **前端 UI 组件** | ❌ | **需要新建** |

## 要改的文件

### 1. 新建 `components/OpenOrders.tsx`

参考 `components/Positions.tsx` 的结构。

数据来源：
```ts
fetchMetanodeOrders(signer, perp?, status?, page, pageSize)
```

字段（`OrderDTO` / `types.Order`）：
```
orderId, perp, signer, paperAmount, creditAmount,
makerFeeRate, takerFeeRate, expiration, nonce, signature,
status, filledAmount, createTime, updateTime
```

status 枚举（后端 `model.OrderStatus*`）：
```
0 = 待处理 Pending
1 = 部分成交 PartialFill
2 = 完全成交 Filled
3 = 已取消 Cancelled
```

展示要求：
- 表格列：时间、市场、方向（paper 正负）、数量、价格（|credit|/|paper|）、已成交/总量、状态、操作
- 方向：`paperAmount > 0` → 买入/Long（绿），`< 0` → 卖出/Short（红）
- 价格：`|creditAmount| / |paperAmount|`，1e6 精度格式化
- 数量：`paperAmount` 是 1e18
- 默认只显示 `status IN (0,1)`（未完成的），可切换全部
- 空状态：「暂无委托」

### 2. 新建 `components/TradeHistory.tsx`

数据来源：
```ts
fetchMetanodeTrades(trader, perp?, page, pageSize)
```

字段（`Trade`）：
```
tradeId, perp, takerOrderId, makerOrderId, taker, maker,
paperAmount, price, takerFee, makerFee, txHash, blockNumber, createTime
```

展示要求：
- 表格列：时间、市场、方向、数量、价格、手续费、txHash（可点击去 Etherscan）
- 方向：判断当前用户是 taker 还是 maker，以此决定买卖方向
- Etherscan 链接：`https://sepolia.etherscan.io/tx/${txHash}`

### 3. 改 `components/TradePage.tsx`

当前（`:436-452`）：

```tsx
<div className="flex h-full items-center gap-6 text-xs">
  <span className="...font-semibold text-white after:...bg-accent">当前仓位</span>
  <span className="text-subtle">当前委托</span>
  <span className="text-subtle">历史成交</span>
</div>
...
<div className="p-2">
  <Positions refreshKey={positionsRefresh} onRequestClose={...} embedded />
</div>
```

改为：
- 加 `const [bottomTab, setBottomTab] = useState<"positions"|"orders"|"trades">("positions")`
- 三个 span 改成 button，根据 `bottomTab` 切换样式（当前选中：白字 + 底部 accent 下划线；未选中：`text-subtle`）
- 内容区域按 `bottomTab` 渲染对应组件

## 数据刷新

`Positions.tsx` 用了 `refreshKey` prop 触发刷新。新组件同样接收 `refreshKey`。
`TradePage` 在订单提交后已有 `positionsRefresh` 状态更新，可共用。

## 参考实现

`components/Positions.tsx`（231 行）是最接近的模板，包含：
- `useAccount()` 取地址
- `fetchMetanodePositions` 调用
- 表格渲染与空状态

## 验证

1. `npx tsc --noEmit` 无错
2. `npm run build` 成功
3. 部署后用已有订单验证：
   - signer `0xEeBD193Cb96D61E93D22FdAeD12313E2BeC8ef6c` 有历史订单
   - 可通过 `GET /perp/api/v1/orders?signer=...` 对照

## 部署流程

```bash
# 本地
cd others/fe && npm run build
tar -czf /tmp/metanode-fe.tar.gz --exclude='.next/cache' .next package.json package-lock.json next.config.js public
scp -i ~/.ssh/t-xjp-server-01 /tmp/metanode-fe.tar.gz ubuntu@43.160.212.151:/tmp/

# 服务器
ssh -i ~/.ssh/t-xjp-server-01 ubuntu@43.160.212.151
TS=$(date +%Y%m%d%H%M%S)
REL=/opt/metanode/fe/releases/$TS && mkdir -p $REL
tar -xzf /tmp/metanode-fe.tar.gz -C $REL
cd $REL && npm ci --omit=dev
ln -sfn $REL /opt/metanode/fe/current
sudo systemctl restart metanode-fe
```

## 注意事项

- 前端 `basePath=/perp`，systemd 已注入 `NEXT_PUBLIC_BASE_PATH`
- API base 是 `NEXT_PUBLIC_METANODE_API_URL=http://43.160.212.151/perp`
- 提交前确认无部署地址写进 `docs/开发问答录.md`（那是问答记录，不是实现文档）
- 服务器改动前在 `/opt/server-ops/` 登记（本次仅前端发布，可简化）
