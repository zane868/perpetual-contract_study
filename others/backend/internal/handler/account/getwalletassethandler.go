package account

import (
	"net/http"

	"metanode/internal/logic/account"
	"metanode/internal/svc"
	"metanode/internal/types"

	"github.com/zeromicro/go-zero/rest/httpx"
)

// 钱包 USDC 余额/授权（后端代理读链）
func GetWalletAssetHandler(svcCtx *svc.ServiceContext) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req types.GetWalletAssetReq
		if err := httpx.Parse(r, &req); err != nil {
			httpx.ErrorCtx(r.Context(), w, err)
			return
		}
		l := account.NewGetWalletAssetLogic(r.Context(), svcCtx)
		resp, err := l.GetWalletAsset(&req)
		if err != nil {
			httpx.ErrorCtx(r.Context(), w, err)
		} else {
			httpx.OkJsonCtx(r.Context(), w, resp)
		}
	}
}
