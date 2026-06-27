// 文字起こし結果の構造化データ型
export interface TranscriptSegment {
  /** 話者ラベル（例: "話者A"）。話者分離オフ時は null */
  speaker: string | null;
  /** タイムスタンプ（MM:SS 形式） */
  time: string;
  /** 発話本文 */
  text: string;
}

export interface TranscriptTopic {
  /** トピックが始まる時刻（MM:SS） */
  time: string;
  /** トピックの見出し */
  title: string;
}

export interface TranscriptData {
  /** エピソード概要（紹介文） */
  summary: string;
  /** 主要トピックのタイムライン */
  topics: TranscriptTopic[];
  /** 本文（話者別・タイムスタンプ付き） */
  segments: TranscriptSegment[];
}

export interface TranscribeOptions {
  /** 話者分離（ダイアライゼーション） */
  diarization: boolean;
  /** フィラー除去（ケバ取り） */
  fillerRemoval: boolean;
}

export interface TranscribeResult {
  title: string;
  data: TranscriptData;
  markdown: string;
}

// ローカル履歴（localStorage）に保存する1件
export interface HistoryItem extends TranscribeResult {
  id: string;
  fileName: string;
  createdAt: number;
  options: TranscribeOptions;
}
