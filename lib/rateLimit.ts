// シンプルなインメモリ・レート制限（固定ウィンドウ方式）。
//
// 注意: カウンタをプロセスメモリ（Map）に保持するため、確実に効くのは
// 単一プロセスのローカル実行・単一インスタンス運用のみ。複数インスタンスや
// サーバーレス（インスタンスが複製・揮発する）環境では各インスタンスごとに
// 別カウンタになり厳密な制限にならない。本格運用で確実に効かせたい場合は、
// Upstash Ratelimit など共有ストアベースの実装へ差し替えること。

interface Bucket {
  count: number;
  /** このウィンドウが切れる時刻（epoch ms） */
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// メモリ肥大化を防ぐため、件数が増えたら期限切れエントリを掃除する
const SWEEP_THRESHOLD = 10_000;

function sweep(now: number): void {
  for (const [key, b] of buckets) {
    if (b.resetAt <= now) buckets.delete(key);
  }
}

export interface RateLimitResult {
  /** 許可されたか（false なら制限超過） */
  allowed: boolean;
  /** ウィンドウあたりの上限回数 */
  limit: number;
  /** 残り許容回数 */
  remaining: number;
  /** 現ウィンドウのリセット時刻（epoch ms） */
  resetAt: number;
  /** 制限超過時、再試行までの推奨待機秒数 */
  retryAfterSec: number;
}

/**
 * key（例: クライアント IP）ごとに、windowMs の間に max 回までを許可する。
 * max <= 0 のときは無制限（常に allowed=true）。
 */
export function rateLimit(
  key: string,
  max: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();

  // 無制限設定（環境変数で 0 以下にしたとき）
  if (max <= 0) {
    return {
      allowed: true,
      limit: max,
      remaining: Number.POSITIVE_INFINITY,
      resetAt: now,
      retryAfterSec: 0,
    };
  }

  if (buckets.size > SWEEP_THRESHOLD) sweep(now);

  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    // 新しいウィンドウを開始
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }

  b.count += 1;
  const allowed = b.count <= max;
  const remaining = Math.max(0, max - b.count);
  const retryAfterSec = allowed ? 0 : Math.ceil((b.resetAt - now) / 1000);

  return { allowed, limit: max, remaining, resetAt: b.resetAt, retryAfterSec };
}
