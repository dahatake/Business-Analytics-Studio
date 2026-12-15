# Business Analytics Studio

経営企画・業務改善チームと経営層が、KPI、課題、施策、データの関係を整理し、意思決定のための議論や説明に使うローカル Web アプリです。初めての方向けの全手順は **[ユーザーガイド](users-guide/README.md)** をご覧ください。

> **実データを使う前に:** 初期画面と `npm run bas -- build "<顧客名>"` が用意するパックは架空のサンプルです。顧客名を指定しても実データの取得・変換はされません。実データで使う方法、入力・取込機能の範囲、確認事項は[実データとProjectパック](users-guide/07-real-data-pack.md)を参照してください。

このアプリは PC 上で動作します。サンプルのほか、Project ごとの KPI・分析・議論の入力、または検証済みのProjectパックを使えます。どちらのデータ経路を使うか、初めに[実データ利用の承認と選択](users-guide/07-real-data-pack.md#実データ利用の承認と選択)を確認してください。

要求は [docs/requirements-definition.md](docs/requirements-definition.md) と追加 UI 要求 F-3.1〜F-3.5、対応と見送りは [docs/traceability.md](docs/traceability.md) にあります。

## ユーザーガイド（目次）

初めて使う方は、以下の順に読むとPCの準備から会議での活用まで進められます。画面キャプチャと項目説明を含む[ガイドの目次](users-guide/README.md)から、目的の章へ直接進むこともできます。

| 順 | ドキュメント | 内容 |
|---|---|---|
| 1 | [Windowsのセットアップ・起動・終了](users-guide/01-setup.md) | 1つのスクリプトで Node.js・依存関係・ビルド・生成AI（なし／GitHub Copilot／Microsoft Foundry）を準備、起動、終了 |
| 2 | [画面の見方と最初の操作](users-guide/02-orientation.md) | 画面上部・左側メニュー・メイン画面・成果物の見方（番号つきの画面）、デモ |
| 3 | [企業とProjectの管理](users-guide/03-projects.md) | 会社/Project作成、保存範囲、バックアップ |
| 4 | [分析・KPI・OKR](users-guide/04-analysis-kpi.md) | 分析手法、入力項目、結果・目標の読み方 |
| 5 | [議論・決定・次のアクション](users-guide/05-discussion.md) | 論点ツリー、記録、編集、変更履歴 |
| 6 | [データカタログの取り込みと突合](users-guide/06-data-catalog.md) | CSV/JSONの項目定義をローカルで突合 |
| 7 | [実データとProjectパック](users-guide/07-real-data-pack.md) | データ準備、JSONパック、検証、起動、Copilot での作成、Work IQ（社内情報） |
| 8 | [会議での確認・出力・保管](users-guide/08-meetings-and-backup.md) | 結果の読み方、共有前確認、エクスポート |
| 9 | [管理者向け：AzureとGitHub Copilotの準備・社内ユーザーの追加](users-guide/09-admin-setup.md) | Foundry リソース・モデル・Entra グループと役割の準備、社内ユーザーの追加・削除、Copilot のシートとポリシー |
| 10 | [他の組織・制限された PC で使う（管理者と利用者の分担）](users-guide/10-other-organizations.md) | 別の組織や、インストールが禁止された PC で使う。Azure・Entra・IT・利用者のだれが何をするか、2人目以降の追加 |

## 起動

> **Node.js をインストールせずに使う（顧客の PC 向け）:** [ダウンロード ページ](https://dahatake.github.io/Business-Analytics-Studio/)または [Releases](https://github.com/dahatake/Business-Analytics-Studio/releases/latest) から PC に合うポータブル zip を入手し、展開して `start.cmd` を開くだけで使えます。手順は[スクリーンショット付きの手順書](site/guide.md)、公開の仕方は [site/README.md](site/README.md) にあります。

以下は、このリポジトリーから起動する手順です。

Node.js 22.18 以上と npm が必要です。ない場合は `setup.ps1 -InstallNode` で、このフォルダーだけに Node.js LTS を入れられます（管理者権限不要、SHA-256 で検証）。

Windows では、初回にセットアップした後、ルート直下の [run.cmd](run.cmd) をダブルクリックするか、コマンドプロンプトから実行してください。セットアップでは使う生成AI（なし／GitHub Copilot／Microsoft Foundry／両方）を選び、その準備まで確認します。詳しくは[第1章](users-guide/01-setup.md)、Azure の管理者は[第9章](users-guide/09-admin-setup.md)を参照してください。

```bat
powershell -ExecutionPolicy Bypass -File setup.ps1
run.cmd
```

毎回、現在のソースから `npm.cmd run build` でビルドし、成功した場合だけアプリをローカル API・中継機能付きで起動します。既存のビルドが新しくてもビルドを省略しません。ビルドに失敗した場合は古いビルドで起動せず、エラーを表示してその終了コードを返します。起動後、PC に設定済みの既定の Web ブラウザーでアプリの URL（既定: `http://127.0.0.1:4173`）を自動で開きます。ブラウザーを新たにインストールすることはありません。停止は、起動したウィンドウで Ctrl+C を押し、「バッチ ジョブを終了しますか (Y/N)?」に Y と答えます（作業データは入力のたびに保存済みです）。別のフォルダーからの実行にも対応し、起動時のパッケージ取得は行いません。前提ツール・依存関係の不足や起動失敗はメッセージと非ゼロの終了コードで通知します。なお、代替の `start.ps1`・`start.sh` は自動ビルドせず、[scripts/check-build.mjs](scripts/check-build.mjs) で古いビルドの起動を止める動作のままです。

ポートを変える場合は `run.cmd --port 4180` と指定できます。`run.cmd` はポートが使用中ならその旨を表示し、次の空きポートへ自動で切り替えて、その URL をブラウザーで開きます。既存のプロセスは停止しません。**同じPC・同じBASフォルダーでは、ポートやブラウザーが変わっても同じ作業データを利用できます。** 自動切り替えを無効にする場合は `run.cmd --strictPort` を指定します。`npm run preview` と E2E は従来どおりポート固定です。

生成 AI（Microsoft Foundry・GitHub Copilot）と Work IQ は、AI 中継を含む `run.cmd`（または `npm run preview`）で起動したときだけ使えます。`start.ps1`・`start.sh` の静的サーバーには AI 中継がありません。

### Work IQ（Microsoft 365 の社内情報）を使う準備（任意）

「Projectパックを Copilot で作成」で、接続先が **Microsoft Foundry** のとき、Microsoft Work IQ で見つけた社内情報（あなたがアクセスできるメール・会議・Teams・OneDrive／SharePoint のファイル）を材料に加えられます。BAS は既定で Microsoft の **Work IQ CLI**（`@microsoft/workiq`）を中継から起動して使うため、BAS 用のアプリの登録や管理者の同意は不要です（Microsoft 365 Copilot のライセンスまたは Copilot Credits は必要です）。GitHub Copilot を選んでいるときは使いません。

```powershell
npm run workiq:check     # Work IQ CLI の起動・サインイン・retrieve ツールを確認（検索も EULA への同意もしない）
# または setup と同時に: powershell -ExecutionPolicy Bypass -File setup.ps1 -WorkIq
```

その後、BAS の **AI 設定** → Work IQ の欄で次の 3 つを行います。

1. **この PC の Work IQ CLI** を選び、**Work IQ CLI を使う** を押す。
2. EULA（[github.com/microsoft/work-iq](https://github.com/microsoft/work-iq)）を読み、ご自身で同意する場合だけ **Work IQ の EULA に同意** を押す（BAS は代わりに同意しません）。
3. **Work IQ の情報取得を検証** を押し、出典付きで取得できたこと（検証日時の表示）を確認する。検証が済むまで Foundry でのProjectパック作成は始められません。

詳しい手順・画面の表示・困ったときの対処は [第7章 Work IQ で社内情報を加える](users-guide/07-real-data-pack.md#work-iq-で社内情報を加えるmicrosoft-foundry-のときだけ)、管理者向けの仕様（REST API で自分のアプリの登録を使う方法を含む）は [docs/relay-config.md](docs/relay-config.md#work-iq-retrieval-verification-microsoft-foundry-or-github-copilot-by-choice) にあります。

### ポートに依存しない保存と旧データの移行

- 企業・Project、分析・KPI・議論・レイアウト・設定、Projectパック、手書きボードは、既定でアプリの `.bas-local/device.sqlite` に保存します。dev／preview／`start.ps1`・`start.sh` が同じ保存先を利用し、アプリ・サーバー再起動後も保持します。オフライン配布物は、その配布フォルダーの `.bas-local` を利用します。別のBASフォルダーや別PCへの自動同期はありません。
- **保存先のフォルダーは［設定］→「データの保存先」のフォルダーのピッカーで変更できます。** BAS のデータがないフォルダーへは全データをコピーして切り替え、データがあるフォルダーはそのデータを開きます。上書き・旧フォルダーの削除はしません。ネットワーク上のフォルダーは選べず、OneDrive などの同期フォルダーは警告します。APIキーは `.bas-local` に残ります。手順は[ユーザーガイド第3章](users-guide/03-projects.md#保存先のフォルダーを変える)。
- **旧版のデータがあるブラウザー・プロファイル・URLで、新版を一度開いてください。** たとえば旧版が `http://127.0.0.1:4173` なら、旧BASを Ctrl+C で停止してから新版を `run.cmd --port 4173 --strictPort` で開きます。ブラウザーの保護により、別ポートの旧localStorage／IndexedDBを直接読むことはできません。一度移行すれば、その後のポート変更でこの手順は不要です。
- 移行前のコピーを端末DBの `legacy_backups` に保存し、元のIndexedDBも削除しません。既存の端末データと異なる旧データがあれば、自動で上書き・結合せず停止します。復旧用コピーをダウンロードしたうえで、旧データをバックアップに残して端末データを使う選択ができます。復旧用JSONは自動インポート用のProjectファイルではありません。
- 画面に「このPCに保存済み」と出てから閉じてください。保存中は離脱を確認し、保存失敗・競合時は操作を停止して復旧用コピーを提供します。未送信の小さな変更はブラウザーの送信待ち領域に残し、再試行時も元の版と照合します。別画面の変更は再読み込みで取得します。同じ項目への古い画面からの上書きは拒否し、共同編集は提供しません。
- 起動時に保存先を固定する場合だけ、サーバー起動前に `BAS_DEVICE_DIR` を同じ絶対パスに設定します（設定中は画面から変更できません）。通常は設定不要です。E2Eは専用保存先とテストごとの名前空間で分離します。
- 端末DBは作業データを平文で保持します。既存のAPIキー保管とは別です。同じ保存先へのファイルアクセス権を持つ利用者間をアプリで分離しません。バックアップ時は全BASサーバーを停止し、`.bas-local` 全体（保存先を変えた場合はそのフォルダーも）を安全な場所にコピーしてください。移行バックアップと旧ブラウザーのコピーは通常のProject削除とは別管理です。

開発時:

```powershell
npm install
npm run dev        # http://127.0.0.1:5173
```

配布用のビルドを確認するとき:

```powershell
npm run build
npm run preview    # http://127.0.0.1:4173
```

## 検証

| コマンド | 内容 |
|---|---|
| `npm run typecheck` | TypeScript（strict）の型検査。翻訳キーの欠落もここで失敗する |
| `npm test` | Vitest: 翻訳の網羅、データの整合性、人物画像の年齢・性別の均衡、KPI の表現の選択、最適化（総当たりとの一致）、API の 2 言語応答 |
| `npm run e2e` | Playwright（Chromium・Pixel 7 のタッチ）: 詳細カード、ドリルスルーと状態の復元、地図、言語の即時切替、reduced motion・ミュート、ライブフィードの負荷時の遅延、axe（WCAG 2.2 AA、全画面×2 言語） |
| `npm run verify` | 上のすべてを順に実行（性能の試験は他の試験と分け、単独で直列に流します） |
| `npm run measure` | 測定の道具（D-8）。基準端末で `-- --headed` を付けて実行し、`logs/measurements/` に生のフレーム間隔・環境・判定を保存 |
| `npm run kpi1 -- <顧客名>` | `logs/timing.json` から KPI-1（生成から起動まで）の p50 と最大値を集計 |

E2E は、初回だけ `npx playwright install chromium` が必要な場合があります。スタブの「Foundry」を相手にした実接続の試験は `$env:BAS_RELAY_TEST_OUTBOUND='1'` のときだけ動きます。E2E は利用者の鍵の保存場所（`.bas-local`）を使わず、試験専用のフォルダーを使います。`npm run e2e` は自動でビルドして 4173 番で起動します（起動済みのサーバーがあれば再利用します）。

## 画面

左のメニューは「はじめに」「分析」「議論と共同作業」「発表」「管理」に分かれています。各画面の番号つきの説明は[ユーザーガイド第2章](users-guide/02-orientation.md#共通画面の読み方)にあります。

| 画面 | 内容 |
|---|---|
| メイン画面 | 選んだ Project の戦略マップ（経営目標 → OKR → KPI → 課題 → 解決策）と、次にやること。補足パネル |
| 成果物 | 業務改善の 5 ステップごとの成果物・完了条件（自動判定と人の確認）・追加する情報、「Copilotでドラフト作成」、Markdown 書き出し。現在のステップの ToDo は画面上部の帯にも表示 |
| 分析 | SWOT・ファイブフォース・バリューチェーン・3C・BSC、KPI と OKR |
| ユースケース | 登録・編集、価値・画像・作成済みモックをまとめたストーリーボード（約 30 秒、画面内・全画面）、モックアプリ |
| 業務プロセス | 現状（ステップ1）とあるべき姿（ステップ2）を同じ図で比較。BPMN のプール／レーン（社外と自社を分離）と VSM の時間、鳥瞰→ステップ→詳細の意味的ズーム、マウスオーバー／フォーカスの概要カード、ループ（手戻り・反復）、ヒト・モノ・カネ・時間への換算、入力と成果物（隠れた小さな作業）、KPI との突き合わせ。「表」「モノの流れ」（サンキー図）「アーキテクチャ」（AsIs／ToBe の比較と 2D／3D）のタブ |
| AI First Analytics | 業務の成果から AI 基盤を段階的に評価する（Hill Climb） |
| 地図 | 拠点（本社・工場・物流センターなど）の位置と拠点間の流れ（2D／3D） |
| 計画 | 解決策ごとの施策と依存関係（ガント） |
| データカタログ | データエンティティ、ユースケースとの対応表、企業データカタログの取り込みと突合、2D／3D ビュアー |
| 一覧 | データの一覧（検索・絞り込み・詳細へのドリルスルー。条件は URL に保存） |
| ワークスペース | ペルソナ別のレイアウト（移動・スナップ・ピン止め・最大化） |
| 議論 | 論点のツリー、決定事項・次のアクション、元に戻す、変更履歴、Business ⇔ IT のレンズ |
| ボード | ペン・タッチのインク、付箋、データカード、PDF／Markdown 出力 |
| プレゼンテーション | 番組構成、ペルソナ別ストーリー、ショーコントロールバー |
| 企業と Project・データ管理・外部連携・運用とブランド・設定（「一般」「AI 設定」のタブ） | 管理の画面。データ管理では Projectパックの確認・取り込み |

メニューにない画面: ステップのダッシュボード（画面上部のステップから開く）、データの関係（タスクからの修正）、To-Be の価値シミュレーション（コスト・CO₂・リードタイムの前後比較とリソースの最適化。画面上部の「ビジネスの成果を広げる」などから開く。以前の「最適化」画面 `#/optimize` のリンクもここを開きます）。

「運用とブランド」ではトーンをこの PC に保存し、Project パックのロゴとその利用条件を確認できます。トーン以外の既存のブランド設定は変更しません。

上部のバーには、アプリ名（メイン画面へ戻る）、サンプルデータのバッジ、作業先（デモ／Project）、全量エクスポート、言語の切り替えと、業務改善の 5 ステップ、プレゼンテーション、現状の説明、画面に書き込む、社内向け表示・動きを減らす・サウンドがあります。その下に企業ニュース（実在の企業のときだけ）、期待されるビジネスの効果、現在のステップのタスク（全ステップの Copilot ドラフト作成・全てのドラフトを承認・成果物・ToDo）が続きます。各ステップの「Copilotで最適化」は、そのステップの戦略・戦術ドラフトを作ります。

## 生成 AI について

生成 AI への送信には、AI 設定で保存した一括同意、設定済みの接続、実接続スイッチが必要です。一括同意は各 AI リクエストに含まれるデータ（自由文・添付を含む）の送信を対象とし、用途ごとの送信確認はありません。無関係な端末内データや接続資格情報を一括送信するものではありません。同意はいつでも取り消せます。用途別の回数・サイズ上限、要求ごとのデータ最小化と検証は維持します（[判断資料](docs/decision-guide.md) D-26）。

実際に送るには、設定の **AI 設定** タブ（左のメニューまたは起動画面の **設定** から開きます。AI の設定はこの 1 か所だけです）で次をすべて行います。

1. Foundry のエンドポイント・デプロイ名・API キーを保存する（キーは localhost の中継が暗号化して保存し、Windows では DPAPI で保護します。画面にも通信にも再表示しません）。
2. 実接続を有効にする。
3. AI 設定で、AI リクエストに含まれるデータと添付が選択した提供者へ送信されることに一度同意する。接続先・モデル変更後は再同意が必要です。

料金の予算管理（月の予算・単価・費用の推定）は廃止しました。アプリは料金を計算・制限せず、各ジョブ（Projectパックの作成、一括生成など）が使った入力・出力・合計トークン数だけを、プロバイダーが報告した値で表示します（報告がなければ「不明」、アプリの推定は「推定」と明記します）。料金は Azure（Foundry）と GitHub（Copilot）で確認してください。外部への送信は、**契約・利用規約・個人情報などの権利処理が、アプリの起動前に済んでいる前提**です（画面にも警告を表示します）。

全ステップのドラフト一括作成では、トークン表の各行に対象のステップと処理名を表示し、分割送信や KPI・OKR の選定・空欄推定も区別します。

中継の保護（待ち受けるアドレス・Host・Origin・外向きの接続先）は環境変数で変えられます。既定は `127.0.0.1` の完全一致だけです。Azure などへ展開するときの設定と注意は [docs/relay-config.md](docs/relay-config.md) にあります。ビルドした画面には Content Security Policy（`unsafe-eval` なし、外部の接続先なし）を付けています。

Projectパックの作成（Foundry のとき）で使う Work IQ は、LLM のトークンとは別に Copilot Credits などで課金される可能性があり、金額はジョブのトークン表示に含まれません。準備は上の「Work IQ（Microsoft 365 の社内情報）を使う準備」を参照してください。

## 生成パイプライン（CLI）

```powershell
npm run bas -- research <顧客名>     # 調査キャッシュ（外部の調査は BLOCKED。サンプルを使ったことを記録）
npm run bas -- build <顧客名>        # work/<顧客名>/ に雛形とProjectパックを用意（不正な項目だけを自己修正）
npm run bas -- verify <pack.json>   # 受け入れ判定。原因と対処を表示し、不合格なら終了コード 1
npm run bas -- launch <顧客名>       # 127.0.0.1 で起動
npm run bas -- package <顧客名>      # オフラインで動く配布物
npm run integrations:check          # 外部連携カタログの検査
npm run workiq:check                # Work IQ CLI の確認（D-14。検索も EULA への同意もしない）
```

所要時間は `logs/timing.json` に記録します。起動・セットアップ用に `start.ps1`／`start.sh`／`start.command`、`setup.ps1`／`setup.sh` があります。Projectパックの形式は [docs/pack.schema.json](docs/pack.schema.json) です。

## 操作

- **詳細カード**: 参照項目にポインターを置く（0.35 秒）、Tab でフォーカス、またはタップで開きます。Esc か外側のタップで閉じます。
- **ドリルスルー**: 参照項目をクリックするか Enter で詳細へ。ブラウザーの「戻る」や画面の「戻る」で、検索・絞り込み・選択・スクロール位置が戻ります。
- **社外向け表示**: 上部の「社内向け表示」ボタンで切り替えます。社外秘の項目と、金額などの社外秘の値を隠します。
- **動きを減らす**: OS の設定に従います。上部のボタンか設定画面で上書きできます。
- **サウンド**: 最初は消音です。上部の「サウンド」でオリジナル BGM「Signal & Clarity」と操作音が鳴ります。音源のダウンロードやサインインは不要です。

## 構成

```
scripts/      生成パイプラインの CLI（bas.ts）
server/       localhost の中継（鍵の暗号化保管、AI 送信の制御）
src/
  app/        画面の登録（modules.ts）と、各モジュールの上部バー・オーバーレイ
  ai/         全体同意と送信ゲート、用途別の回数・間隔の上限とトークン記録、データ最小化、AI 呼び出しの入口
  modules/    機能モジュール（workspace, show, ink, threed, process, project, usecases, ai, ops）
  api/        ローカル API（Vite の dev/preview に載せる。届かなければブラウザー内で同じ処理を実行）
  audio/      Web Audio による BGM・操作音
  charts/     d3 の図（KPI、前後比較、優先順位、レーン図）
  config/     受け入れの観点の具体値（PARAMS）
  data/       zod スキーマ、サンプルパック、関係の構築
  domain/     KPI の表現選択、最適化（最小費用流）、優先順位、サマリー
  i18n/       日本語・英語の辞書（ja.ts がキーの正本）
  screens/    画面
  state/      設定・Project別データ（端末保存）、ルーター（URL）、ライブフィード、動きの設定
  ui/         詳細カード、参照、画像、パネルなど
tests/        Vitest
e2e/          Playwright
```

## 補足

- 画面上部には Project の KPI/OKR 試算とProjectパック記載の便益を分けて表示し、詳細カードと全成果一覧を開けます。試算がない項目は予測値を作らず、データからの提案や不足を明示します。表示遅延の負荷測定は設定画面から実行できます（条件は `src/config/params.ts`）。
- axe の検査では、Fluent UI のフォーカス管理（Tabster）が `<body>` 直下に置く `data-tabster-dummy` 要素だけを除外しています（axe の既知の誤検知）。
- 決定の記録と判断資料は [docs/decision-guide.md](docs/decision-guide.md)、人や実機による測定の手順は [docs/measurement-plan.md](docs/measurement-plan.md)、機能モジュールの規約は [docs/module-guide.md](docs/module-guide.md)、要求との対応と BLOCKED の一覧は [docs/traceability.md](docs/traceability.md) にあります。
- 利用テスト（F-3.4.2）は [計画](docs/usability-test.md) のみで、まだ実施していません。
- ライセンスは [LICENSE](LICENSE)、依存と素材は [CREDITS.md](CREDITS.md) を参照してください。
