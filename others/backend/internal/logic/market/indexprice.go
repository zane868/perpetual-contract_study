package market

import (
	"context"

	"metanode/internal/listener"
	"metanode/internal/svc"
	"metanode/internal/types"

	"github.com/ethereum/go-ethereum/common"
)

// applyIndexPrice 将现货指数写入市场 DTO（前端展示 2 位小数）。
// 外部行情源不可用（未启用或尚无 tick）时回退到链上 getMarkPrice，
// 保证测试环境下 index 不会为空、且与 mark 同口径。
func applyIndexPrice(pm *types.PerpMarket, svcCtx *svc.ServiceContext, perpAddress string) {
	if src := svcCtx.IndexPrice; src != nil {
		if d, ok := src.IndexPriceDisplay(perpAddress); ok && d != "" {
			pm.IndexPrice = d
			return
		}
		if raw, ok := src.IndexPrice1e6(perpAddress); ok {
			pm.IndexPrice = listener.FormatIndexDisplayFrom1e6(raw)
			return
		}
	}
	if svcCtx.Chain != nil {
		if mp, err := svcCtx.Chain.GetMarkPrice(context.Background(), common.HexToAddress(perpAddress)); err == nil && mp.Sign() > 0 {
			pm.IndexPrice = FormatMarkDisplay(mp.String())
		}
	}
}
