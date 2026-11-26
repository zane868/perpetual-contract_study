package account

// GetWalletAsset：由后端代理读取 USDC 余额/授权额度。
// 目的：浏览器在 HTTP 或受限网络下直连公共 RPC 可能持续失败，导致前端一直显示"读取中"。

import (
	"context"
	"math/big"

	"metanode/internal/svc"
	"metanode/internal/types"

	"github.com/ethereum/go-ethereum/common"
	"github.com/zeromicro/go-zero/core/logx"
)

type GetWalletAssetLogic struct {
	logx.Logger
	ctx    context.Context
	svcCtx *svc.ServiceContext
}

func NewGetWalletAssetLogic(ctx context.Context, svcCtx *svc.ServiceContext) *GetWalletAssetLogic {
	return &GetWalletAssetLogic{Logger: logx.WithContext(ctx), ctx: ctx, svcCtx: svcCtx}
}

func (l *GetWalletAssetLogic) GetWalletAsset(req *types.GetWalletAssetReq) (*types.GetWalletAssetResp, error) {
	if l.svcCtx.Chain == nil {
		return &types.GetWalletAssetResp{Code: 503, Message: "chain client unavailable"}, nil
	}
	if !common.IsHexAddress(req.Trader) {
		return &types.GetWalletAssetResp{Code: 400, Message: "invalid trader address"}, nil
	}

	holder := common.HexToAddress(req.Trader)
	bal, err := l.svcCtx.Chain.WalletUSDCBalance(l.ctx, holder)
	if err != nil {
		l.Errorf("WalletUSDCBalance %s: %v", req.Trader, err)
		return &types.GetWalletAssetResp{Code: 502, Message: "rpc error: " + err.Error()}, nil
	}

	allowance := big.NewInt(0)
	spender := common.Address{}
	if common.IsHexAddress(req.Spender) {
		spender = common.HexToAddress(req.Spender)
	}
	if spender != (common.Address{}) {
		if a, err := l.svcCtx.Chain.USDCAllowance(l.ctx, holder, spender); err == nil {
			allowance = a
		} else {
			l.Errorf("USDCAllowance: %v", err)
		}
	}

	const decimals = 6
	human := new(big.Float).SetInt(bal)
	human.Quo(human, new(big.Float).SetInt(big.NewInt(1_000_000)))

	return &types.GetWalletAssetResp{
		Code:          0,
		Message:       "ok",
		UsdcAddress:   l.svcCtx.Chain.USDCAddress().Hex(),
		Balance:       bal.String(),
		BalanceHuman:  human.Text('f', 2),
		Allowance:     allowance.String(),
		Decimals:      decimals,
		DealerAddress: l.svcCtx.Chain.Dealer().Hex(),
	}, nil
}
