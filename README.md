<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/icon-dark.png"><img src=".github/icon.png" width="144" alt=""></picture></p>

<h1 align="center">PDF-diffcheck</h1>

<p align="center">図面や契約書の旧版と新版の PDF を比較し、変更箇所を一覧で表示する Web ツールです。<br>インストールは不要です。処理はブラウザ内で完結し、ファイルは外部に送信されません。</p>

<p align="center"><a href="https://chichoarea.github.io/PDF-diffcheck/"><img src=".github/open-ja.svg" height="40" alt="ブラウザで開く"></a></p>

<p align="center">
<b>日本語</b>　<a href="README.en.md">English</a>　<a href="README.zh.md">中文</a>　<a href="LICENSE"><img align="absmiddle" src="https://img.shields.io/badge/license-Apache--2.0-1a63d1" alt="Apache License 2.0"></a>
</p>

![平面図の比較結果。変更された扉を旧版と見比べ、確認した項目に印を付けている](.github/readme-ja.gif)

<p align="center"><sub>変更のない部分は薄いグレーで表示し、変更箇所は青い枠で囲みます。変更前の内容は赤で表示します。</sub></p>

旧版からどこが変わったのか、すぐに知りたくて作りました。

## 図面の比較

<table>
<tr>
<td width="50%" valign="top"><img src=".github/readme-ja-door.png" alt="旧版と新版で開き勝手が逆になった扉"><br><b>扉の開き勝手</b><br>16 本の線分が変わっていますが、一覧では 1 件の変更にまとめて表示します。左が旧版、右が新版です。</td>
<td width="50%" valign="top"><img src=".github/readme-ja-table.png" alt="AW2 の数量が 5 から 6 に変更された建具表"><br><b>建具表の数量</b><br>AW2 の数量が 5 から 6 に変更されています。表はセル単位で比較します。</td>
</tr>
<tr></tr>
<tr>
<td valign="top"><img src=".github/readme-ja-note.png" alt="断熱材の厚さが 105mm から 120mm に変更され、4 番が追加された特記"><br><b>特記の変更と追加</b><br>断熱材の厚さが 105mm から 120mm に変わり、4 番の項目が追加されています。</td>
<td valign="top"><img src=".github/readme-ja-list.png" alt="変更内容と位置を並べた一覧"><br><b>変更箇所の位置</b><br>変更ごとに、通り芯、表の名称、特記の番号などを表示します。</td>
</tr>
</table>

新旧で図の位置や縮尺が異なる場合は、図が重なるように自動で調整してから比較します。途中にページが追加されていても、対応するページを自動で判別します。

図面では、変更箇所ごとに図面番号と図面名称を表示します。表題欄のない冊子では、紙面に印刷されているページ番号を表示します。読み取れない場合は PDF のページ数だけを表示します。

国土交通省の標準図の令和4年版と令和7年版（各約 175 ページ）を比較したところ、手元の Mac で 20 秒ほどでした。

## 契約書・仕様書の比較

ページ単位ではなく、文書全体を通して比較します。たとえば、途中に一文が加わって後ろの文章が次のページに移っても、内容が同じであれば変更として扱いません。

![支払期限が 30日以内から 60日以内に変更された契約書の比較結果](.github/readme-ja-document.png)

<p align="center"><sub>支払期限が「30日以内」から「60日以内」に変わっています。赤い三角は、文が削除された位置を示しています。</sub></p>

## 変更内容の下書き（任意）

変更ごとに「変更内容」「変更前」「変更後」の文を下書きできます。比較結果の画面上部にある「文を下書き」から利用します。作成された文は画面上で修正でき、CSV にも出力されます。

図面の場合、文字や数値の変更、位置の移動、図面内の凡例に載っている記号の変更は、ツールだけで文を作成します。外部への送信はなく、費用もかかりません。

残りの変更は、OpenAI、Anthropic、Google などの API キーをお持ちであれば、AI で下書きできます。AI を使う場合は、変更箇所の画像と文字、位置、図面番号と図面名称が、指定したサービスに送信されます。PDF ファイルそのものは送信されません。API キーは保存されず、ページを閉じると消えます。利用料金は、各サービスとの契約に応じてかかります。

作成されるのはあくまで下書きです。必ず図面と見比べて確認してください。

## 使い方

1. [PDF-diffcheck](https://chichoarea.github.io/PDF-diffcheck/) を開き、旧版と新版の PDF をまとめてドラッグ＆ドロップします。新旧が逆になった場合は、⇄ をクリックして入れ替えます。
2. 図面か文書かは自動で判断され、そのまま比較が始まります。判断できない場合は、どちらとして比較するかを選択します。比較後も、画面上部の「図面」「文書」で切り替えられます。
3. 右側の一覧から項目を選び、変更内容を確認します。Space キーを押している間は旧版が表示されます。
4. 確認した項目に「問題なし」「要対応」「誤検出」のいずれかの印を付けます。一覧は CSV で出力して、Excel で開くことができます。

ページを閉じると、付けた印は消えます。後で確認を再開したい場合は、ページを閉じる前に「確認の記録」（JSON ファイル）を出力しておいてください。次回、そのファイルを 2 つの PDF と一緒にドロップすると、印が復元されます。

## 制限事項

すべての変更を検出できるとは限りません。はじめて使う際は、変更箇所がわかっている PDF で試すことをおすすめします。

- PC 専用です。ブラウザのウィンドウ幅は 1280px 以上必要です。
- 動作確認は Chrome でのみ行っています。
- 一度に比較できるのは 2 ファイルです。図面が 1 枚ずつ別の PDF になっている場合は、あらかじめ新旧それぞれ 1 つの PDF に結合してください。
- 契約書や仕様書の比較は文字のみが対象です。図や写真、書式の変更は検出しません。
- 図面か文書かの自動判断は、誤ることがあります。文書として比較した場合は、一覧の上にその旨を表示します。図や線の変更も確認したいときは「図面」に切り替えてください。
- OCR には対応していません。スキャンした PDF は文字を読み取れないため、画像として比較します。
- 罫線のない表では、1 つの変更が複数の項目に分かれることがあります。
- 変更箇所を書き込んだ PDF の出力には対応していません。

## 開発

[![test](https://img.shields.io/github/actions/workflow/status/chichoarea/PDF-diffcheck/ci.yml?branch=main&label=test)](https://github.com/chichoarea/PDF-diffcheck/actions/workflows/ci.yml)

Node.js 26 が必要です。

```bash
npm ci
npm run dev
```

`npm run fixtures` でテスト用の PDF を生成できます。この README に掲載している図面と契約書も、このコマンドで生成した架空のサンプルです。

## ライセンス

[Apache License 2.0](LICENSE) で公開しています。商用利用も可能です。

改変版や、本ツールを組み込んだソフトウェアを公開・配布する場合は、[NOTICE](NOTICE) に記載の名称と URL を残してください。記事などで紹介する際も、このリポジトリへのリンクを載せていただけると嬉しいです。

使用しているライブラリのライセンスは [THIRD-PARTY-LICENSES.txt](https://chichoarea.github.io/PDF-diffcheck/THIRD-PARTY-LICENSES.txt) に記載しています。
