# 一日一創アーカイブ

[福野泰介の一日一創](https://fukuno.jig.jp/) の全記事をずらっと振り返り、全文検索できるウェブサイト。

https://taisukef.github.io/ced/

- 全文検索（スペース区切りで AND、`-語` で除外、`#タグ` でタグ絞り込み）
- 年別グラフから年で絞り込み、タグクラウドから絞り込み
- カード表示 / リスト表示、新しい順 / 古い順、🎲 ランダム
- 検索条件は URL に保存（例: `?q=IchigoJam&y=2015`）
- キーボード `/` で検索欄へ

## データ更新

```sh
node tools/fetch.js        # 差分更新
node tools/fetch.js --all  # 全件取得
```

記事データは fukuno.jig.jp の電子署名付きデータ (rensa, CBOR) から取得し `data/ced.json` に保存。GitHub Actions で毎日自動更新。

## ライセンス

- コード: MIT
- 記事データ: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) 福野泰介
