-- MetaNode 缺失表（Postgres）：positions / withdraws / klines / liquidations / markets

CREATE TABLE IF NOT EXISTS public.positions (
    id BIGSERIAL PRIMARY KEY,
    trader VARCHAR(42) NOT NULL,
    perp VARCHAR(42) NOT NULL,
    paper TEXT NOT NULL DEFAULT '0',
    credit TEXT NOT NULL DEFAULT '0',
    update_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_positions_trader_perp UNIQUE (trader, perp)
);
CREATE INDEX IF NOT EXISTS idx_positions_trader ON public.positions (trader);

CREATE TABLE IF NOT EXISTS public.withdraws (
    id BIGSERIAL PRIMARY KEY,
    tx_hash VARCHAR(66) NOT NULL,
    trader VARCHAR(42) NOT NULL,
    primary_amount TEXT NOT NULL DEFAULT '0',
    secondary_amount TEXT NOT NULL DEFAULT '0',
    status INT NOT NULL DEFAULT 0,
    block_number BIGINT NOT NULL DEFAULT 0,
    create_time TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_withdraws_trader ON public.withdraws (trader);

CREATE TABLE IF NOT EXISTS public.klines (
    id BIGSERIAL PRIMARY KEY,
    perp VARCHAR(42) NOT NULL,
    interval_type VARCHAR(8) NOT NULL,
    open_time TIMESTAMPTZ NOT NULL,
    open_price TEXT NOT NULL DEFAULT '0',
    high_price TEXT NOT NULL DEFAULT '0',
    low_price TEXT NOT NULL DEFAULT '0',
    close_price TEXT NOT NULL DEFAULT '0',
    volume TEXT NOT NULL DEFAULT '0',
    CONSTRAINT uq_klines_perp_interval_time UNIQUE (perp, interval_type, open_time)
);
CREATE INDEX IF NOT EXISTS idx_klines_query ON public.klines (perp, interval_type, open_time);

CREATE TABLE IF NOT EXISTS public.liquidations (
    id BIGSERIAL PRIMARY KEY,
    tx_hash VARCHAR(66) NOT NULL,
    perp VARCHAR(42) NOT NULL,
    liquidator VARCHAR(42) NOT NULL,
    liquidated_trader VARCHAR(42) NOT NULL,
    paper_change TEXT NOT NULL DEFAULT '0',
    credit_change TEXT NOT NULL DEFAULT '0',
    insurance_fee TEXT NOT NULL DEFAULT '0',
    block_number BIGINT NOT NULL DEFAULT 0,
    create_time TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_liquidations_liq ON public.liquidations (liquidator, create_time DESC);
CREATE INDEX IF NOT EXISTS idx_liquidations_liqed ON public.liquidations (liquidated_trader, create_time DESC);

CREATE TABLE IF NOT EXISTS public.markets (
    id BIGSERIAL PRIMARY KEY,
    address VARCHAR(42) NOT NULL,
    name TEXT NOT NULL,
    initial_margin_ratio TEXT NOT NULL DEFAULT '0',
    liquidation_threshold TEXT NOT NULL DEFAULT '0',
    liquidation_price_off TEXT NOT NULL DEFAULT '0',
    insurance_fee_rate TEXT NOT NULL DEFAULT '0',
    is_registered BOOLEAN NOT NULL DEFAULT TRUE,
    create_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_markets_address UNIQUE (address)
);
