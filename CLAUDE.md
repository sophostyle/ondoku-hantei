# 教科書 音読チェック（ondoku-hantei）

英語の教科書の本文を1文ずつ表示し、音読した声をブラウザの音声認識で聞き取って、単語ごとに「伝わった（緑）／伝わらなかった（赤）」を表示するアプリ。採点はしない。自分用。GitHub → Vercel で公開（push すれば自動で反映）。

## ファイル
- `index.html` / `style.css` … 画面。見た目は `sophostyle/nihongo-eigo` に合わせている
- `app.js` … 画面の動き、音声認識（Web Speech API, en-US, continuous, maxAlternatives 5）、お手本の読み上げ（speechSynthesis）、マイクのテスト（getUserMedia の音量バー）。スタートを押したときに getUserMedia でマイクを開いて許可を取り、練習中は開いたままにする（閉じると次の文でマイクが使えなくなるブラウザがあるため）。終了画面・はじめの画面で閉じる。認識が not-allowed / audio-capture で失敗したら、マイクを開き直して一度だけ聞き直す
  - 聞く時間: 押してから話し始めるまで10秒待つ／話したあと3.5秒黙ったら判定／最長45秒。ブラウザが途中で勝手に聞き取りを終えたら、聞き取った分をつなげたまま自動で聞き直す（最大10回）
- `match.js` … 正解の文と聞き取った文の照らし合わせ（最長共通部分列）。短縮形・数字・時刻（6:00）・ハイフン・略語の点（U.K.）・イギリス式つづり・2語に分かれた聞き取りを同じとみなす。Node でも `require` できる
- `sentences.json` … 本文データ
  - `units[]` … `label`（例: "1年 Unit 5"）、`title`、`pages`、`parts[]`
  - `parts[]` … `name`（"Part 1" など）、`note`、`sentences[]`（`text`、会話文は `speaker`）
  - `japanese` … 日本語の名前・言葉 `{ 単語: お手本で読ませるつづり }`（例: "Fumiya": "Foomeeyah"）。ここにある単語は音読の判定をしない（点線で表示、常に OK）。お手本の音声では英語読み（フマイヤ）にならないよう、つづりを置きかえて読ませる。`_` で始まるキーは説明用で無視。新しい Unit で日本人名や日本語の言葉が出たら足す
  - `names` … 人名などの聞き取り違いの許容リスト `{ 正式: [聞き取られ方, ...] }`。新しい Unit で人名が増えたら足す

- スタート画面の Unit とパートは**複数選べる**（2026-12-27）。文は教科書の順に出る。パートは名前（"Part 1" など）でそろえて選ぶ

## 本文の分け方の決まり
- 1文ずつに分ける
- 「Yes.」「Not every day.」のように1〜2語だけの文は、音声認識が拾いにくいので、同じ人の次（または前）の文とつなげて1つにする
- 会話文は `speaker` に話し手の名前（表示するだけで、読まなくてよい）
- 本文は Part ごとと Read and Think。Key Sentences や Practice、Activity は入れない

## 教科書の読み取り方（Lentrance）
- 本棚: https://www.lentrance.com/store/mypage/bookshelf （ログインが切れていたら、ユーザーにログインしてもらう）
- 教科書: NEW HORIZON English Course 1（東京書籍）
- ページ画像の URL: `https://www.lentrance.com/contents/c/2/cb1b5e67-966c-451a-9d3c-a958e824d4c2/e/OEBPS/001-0062/001-0062.webp`
  - `001-XXXX` の数字が教科書の印刷ページ番号と一致する（p.62 → `001-0062`）
  - 文字は画像なので、内蔵ブラウザで開いてスクリーンショット・ズームで読む。このサイトではスクリプトや通信内容の読み取りは使えない
- ページ画像の URL を直接開くと 403 になることがある。そのときは先に本棚から教科書を開いて（ビューアが開けば OK）、それからページ画像の URL を開く
- 読み取り済み（各 Unit とも 扉 → Part 1（2ページ）→ Part 2（2ページ）→ Read and Think（1ページ））
  - 1年 Unit 5「My Brother in Hawaii」（扉 p.61、本文 p.62〜66）
  - 1年 Unit 6「A Rakugo Performer from the U.K.」（扉 p.71、本文 p.72〜76）
  - 1年 Unit 7「An Online Tour of the U.K.」（扉 p.81、本文 p.82〜86）
  - 1年 Unit 8「Think Globally, Act Locally」（扉 p.91、本文 p.92〜96）
- 参考: 次の Unit 9 は p.101 前後から（未確認）

## 動作環境
- 音声認識は Chrome / Edge（パソコン）、Safari（iPhone・iPad）で動く。Firefox は不可
- 音声認識はインターネット接続が必要。マイクの許可が必要
