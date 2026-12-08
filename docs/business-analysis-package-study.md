# 業務分析ドキュメント（意思決定パッケージ）の比較分析と設計（FR-401）

2026-12-08。正本の資料: `work/業務分析ドキュメント_シナリオ別調査レポート.docx`（以下「調査レポート」。`work/` は Git の対象外）。要求は [FR-401](requirements-definition.md)、判断は [D-72](decision-guide.md)。

## 1. 調査レポートの要点

調査レポートの結論は、戦略コンサルタントの成果物は固定の「業務分析報告書」一式ではなく、**次に下す意思決定に合わせて選び、互いにつなげた意思決定パッケージ**であるということ。つながりは「経営目標 → 対象能力 → 対象業務 → 現状の事実 → 根本原因 → 変革選択肢 → To-Be → 投資判断 → 実行 → 効果検証」。

| 調査レポートの要素 | 内容 |
|---|---|
| 13 のシナリオ（§3） | 経営診断・全社業務棚卸し・個別業務改善・プロセスマイニング・BPR・ERP/CRM 導入・シェアードサービス／BPO・コスト削減・生成 AI／エージェント・品質／統制・PMI・顧客体験・定着。シナリオごとに状況・答える問い・作るドキュメント・完成条件がある |
| 判断表（§4） | クライアントの問い 12 個 → 最初に作る成果物 → 次に必要な成果物 |
| 標準的な最小成果物セット（§5） | 8 文書（Executive Summary、Analysis Scope and Methodology、Business Process Inventory、As-Is Process and Performance Analysis、Key Issues and Root Causes、To-Be Process / TOM、Initiative Portfolio and Business Case、Roadmap, KPI and Governance）。AI を含む場合は 3 文書（AI Opportunity and Alternatives、AI Risk and Human Oversight、PoC Evaluation and Benefits Realization）を追加 |
| 追跡可能性（§6） | OBJ・CAP・PRC・ISS・AI・INI・KPI・RSK の ID で、施策の必要性・解決する課題・KPI への寄与・効果の測定データ・AI 停止時の影響・最終責任者を追跡する |
| 品質基準（§7） | 事実性・意思決定可能性・再現性・検証可能性の 4 観点・16 項目 |
| 3 層（§8） | 事実を確立する／変革を設計する／意思決定と実行を可能にする |
| 生の素材（§1.2） | イベントログ・取引明細・規程・会議録・現場観察・処理件数・組織図・VOC/監査指摘・予算・KPI 実績 |
| Business Process Inventory の項目（§3 詳細） | 識別（ID・階層・APQC ID）、責任（オーナー・承認者）、業務特性（頻度・件数・季節性・例外率）、パフォーマンス、入出力、技術、課題、変革可能性、リスク、証拠（出典・確認者・確認日・信頼度） |
| AI の評価区分（§3 詳細） | Business Value・Process Readiness・Data Readiness・Technical Feasibility・Risk・Human Oversight・Adoption・Economics。AI の前に廃止・簡素化・集約・ルール化・RPA を比べる |

## 2. 現行実装との比較

### 2.1 最小成果物セット（8 + 3）

| 文書 | 現行で使えるデータ（再利用） | 差分（FR-401 前） | FR-401 で行ったこと |
|---|---|---|---|
| 1 エグゼクティブサマリー | ステップの要約（FR-319）、課題の論点（FR-385）、選ぶ順序の推奨（FR-398） | 文書として書き出せない。「誰が何をいつ決めるか」の一覧がない | 決めてほしいこと（意思決定・論点）、状況と核心、主な発見、推奨、投資と品質、未記入の件数を 1 文書に |
| 2 分析範囲と方法 | 成果物の欄（範囲・スポンサー）、出典、5 つの分析手法 | 手法と標準の対応、データの限界の記述がない | 問い、一次情報の内訳、手法と標準の適用状況、データの限界（出典率・仮評価・推計・ログ計測の有無） |
| 3 業務プロセス一覧 | `extensions.workflow`（工程・レーン・フェーズ・件数・時間・入出力・データ） | APQC ID・業務オーナー・例外率・課題との対応・確認者/確認日/信頼度がない | `extensions.businessAnalysis.processes` を追加し、14 列の一覧に |
| 4 現状プロセスとパフォーマンス | 業務プロセスの計算（最長経路・工数・FTE・TDABC・ボトルネック・手戻り・KPI 突合） | 画面にはあるが文書にない | 指標、ボトルネック、工数とコスト（算式つき）、部門別負荷、手戻り、ヒアリングとログ・KPI の突合 |
| 5 主要課題と根本原因 | 課題・原因、優先順位、パレート、核心、論点、遅延コスト | 文書の形でまとまっていない | 優先順位表・パレート・核心・論点（反証条件）・Cost of Delay |
| 6 To-Be / TOM | あるべき姿の欄、工程の To-Be の変更 | TOM の 10 観点（Strategy〜Sourcing）の点検がない | ECRS の変更表、As-Is/To-Be 比較、TOM の 10 観点の充足、ギャップ |
| 7 施策ポートフォリオとビジネスケース | 解決策（種類・段・実現性・費用・効果）、回収年数、P10–P90、課題の見極め | 非投資領域、NPV の前提が明示されない | ポートフォリオ表、選択肢の比較、KPI の見込み、投資しない領域、財務の前提（割引率は【要記入】） |
| 8 ロードマップ・KPI・ガバナンス | 施策、KPI、KPI の定義の欄、RACI、引き継ぎの確認 | 意思決定の一覧・RCM・定着計画がない | ロードマップ、KPI（基準値・目標・出典）、定義、意思決定・RACI・承認記録、RCM、定着 |
| 9 AI 機会と代替手段 | 種類（プロンプト・エージェント）、AI の使い方（FR-384）、選ぶ順序、製品（FR-394） | 8 区分の評価、AI 以前の選択肢の対比がない | AI ユースケース一覧、AI 以前の段の候補、8 区分の評価 |
| 10 AI リスクと人の監督 | AI 基盤（FR-386）、規程（requirementEvidence）、仕様書の節（役割分担・代替・監視） | NIST AI RMF の点検、AI リスクの統制がない | AI リスクと統制、NIST AI RMF の 4 機能、人と AI の責任分担、方針・規程 |
| 11 PoC 評価と効果実現 | 論点の仮説・反証条件、評価結果、KPI への貢献 | 中止・修正・拡張の条件の一覧がない | PoC 設計表、評価の記録、効果実現計画、判定条件 |

### 2.2 13 のシナリオと判断表

アプリは業務改善の 5 ステップを前提にしているため、13 のシナリオのうち 3（個別業務改善）・5（BPR）・6（システム導入）・9（AI）は既存のデータでほぼ満たせる。1（経営診断）・8（コスト削減）・10（統制）は追加の項目（ケイパビリティ・費用配賦・リスクと統制）で部分的に満たせる。4（プロセスマイニング）・7（SSC/BPO）・11（PMI）・12（顧客体験）・13（定着）は専用の分析（イベントログの取り込み、拠点別の量、統合の移行状態、カスタマージャーニー、ADKAR）を要し、今回は**作りすぎない**（判断表の行に「データ不足」と次に集める生素材を示すだけにする）。判断表 12 行はパッケージの付録 C に、状態（作成済み・一部・データ不足）と対応する文書番号つきで載る。

## 3. 各ステップの画面に表示する分析項目

ステップの成果物画面（`/deliverables?step=<段>`）に「業務分析ドキュメント（意思決定パッケージ）」パネルを置き、そのステップが支える文書と、未記入の項目・集める生素材・入力場所へのリンクを示す。

| ステップ | 支える文書 |
|---|---|
| 1 現状分析 | 2 分析範囲と方法、3 業務プロセス一覧、4 現状プロセスとパフォーマンス、5 主要課題と根本原因 |
| 2 あるべき姿 | 6 To-Be / TOM |
| 3 KPI/OKR 定義 | 8 ロードマップ・KPI・ガバナンス、11 PoC 評価と効果実現 |
| 4 ソリューション作成 | 7 施策ポートフォリオ、9 AI 機会、10 AI リスク、11 PoC |
| 5 要求定義・計画 | 全文書（品質基準の判定と保存） |

## 4. 保持するエンティティとデータ項目

既存のデータを最大限に再利用し、足りないものだけを Projectパックの任意項目 `extensions.businessAnalysis`（社外秘）に加えた。スキーマは `src/data/extensionSchemas.ts`、検査は `src/data/verify.ts`。

| 区分 | 項目 | 使う文書 |
|---|---|---|
| capabilities（CAP） | id、name、level（1〜3）、parentId、role（差別化／標準）、maturity・importance（1〜5）、stageIds、issueIds、sourceIds | 判断表、TOM、追跡 |
| processes（PRC の属性） | stageId、pcfId（APQC PCF）、ownerRole、approverRole、frequency、seasonality、exceptionRatePct、errorRatePct、systems、issueIds、options（廃止・集約・標準化・自動化・AI・外部委託）、riskCategories、confirmation（by・at・confidence）、sourceIds | 業務プロセス一覧、追跡（PRC → ISS） |
| risks（RSK） | id、title、category（戦略〜AI の 8 区分）、likelihood・impact（資料の評価だけ）、ownerRole、controls（name・type・test・ownerRole）、residual、stageIds、solutionIds、issueIds、sourceIds | RCM、AI リスク、追跡 |
| decisions（DEC） | id、question、deciderRole、due、options、status（open・decided）、outcome、sourceIds | エグゼクティブサマリー、ガバナンス |

すべての項目に出典が必須で、人名ではなく役割で書く。評価値（発生可能性・影響）は資料に書かれた評価だけを受け付け、推定で埋めない。生成の回答は項目ごとに検査し、存在しない参照だけを外す（`sanitizeBusinessAnalysis`）。

## 5. Projectパック作成時に追加で入手するデータとプロンプト

- アプリのパック作成（FR-311）: Work IQ の検索に `rules`（規程・ガイドライン・SLA）と `voice`（問い合わせ・障害・監査指摘）を加え、段階 B のプロンプトに工程 id の一覧と `extensions.businessAnalysis` の規則を足した。
- Microsoft 365 Copilot だけで作る場合: `docs/copilot-customer-pack-prompt.md` に「3. 業務分析の追加取得」を追加し、データ管理画面からコピーできるようにした。2 と同じチャットで送ると、規程・権限表・監査指摘・決裁記録・処理件数の記録などの一次資料から項目を足した `pack.json` を返す。
- パッケージに残る【要記入】は、同梱の「Copilot 用プロンプト」（`*-copilot-prompt.txt`）で埋める。未記入の一覧と集める生素材、根拠区分（【事実】【推定】【仮説】【要確認】）、ID を変えない規則を含む。

## 6. 出力

| ファイル | 内容 |
|---|---|
| `<企業>-<Project>-業務分析ドキュメント-<基準日>.html` | 1 ファイルで完結するリッチな HTML（目次・凡例・根拠区分のバッジ・指標のカード・棒グラフ・表・付録 A〜E、印刷時は文書ごとに改ページ。外部の読み込みなし） |
| `….md` | 同じ内容の Markdown（根拠区分は【事実】などの記号） |
| `…-copilot-prompt.txt` | 【要記入】を社内資料から埋める Microsoft 365 Copilot 用プロンプト |

保存は File System Access API の保存ダイアログで、保存先とファイル名を利用者が選ぶ（Microsoft Edge・Chrome）。［3 つのファイルをフォルダーに保存］はフォルダーを選んで 3 ファイルを書く。ダイアログを出せないブラウザーではダウンロードに切り替える。ソフトウェアの一括書き出し（`*-software.zip`）にも `00-業務分析ドキュメント（意思決定パッケージ）/` として同梱する。

## 7. 正しさを示すもの

- 決定的な生成: 同じデータから同じ文書（`tests/analysis-package.test.ts`）。数値はすべて既存の計算（業務プロセス・回収年数・シミュレーション）から作り、文書の中で計算しない値には根拠区分を付ける。
- ID の一貫性: 本文に出る追跡 ID がすべて付録 E の対応表にある（同テスト）。
- 創作しない: 空の Project では全文書が【要記入】と生素材・入力場所を示し、品質基準は不合格になる（同テスト）。
- 社外向けの除外: 社外秘の項目・エンティティが HTML・Markdown に出ない（同テスト）。
- パックの検査: `node scripts/bas.ts verify` が `extensions.businessAnalysis` の出典と参照を検査する（同テスト、`docs/pack.schema.json`）。
- 画面と保存: `e2e/analysis-package.spec.ts`（保存ダイアログ・フォルダー保存・ダウンロードへの切り替え・リンク・axe）。
- 最終的な正しさは、業務オーナー・財務・リスク部門の確認（引き継ぎの記録）と、PoC・並行運用の測定で示される。パッケージは品質基準の「検証可能性」でその記録の有無を示す。

## 8. 作らなかったもの（FR-401 の時点）

FR-401 では、ケイパビリティ・リスク・意思決定を画面で編集する機能、イベントログの取り込みとプロセスマイニング、Capability Heatmap の図、カスタマージャーニー、ADKAR の調査票を作らなかった。これらは FR-402（§9）で作った。

## 9. FR-402: 業務分析データの作成と分析

2026-12-08。要求は [FR-402](requirements-definition.md)、判断は [D-73](decision-guide.md)。左メニュー「分析」の［業務分析データ］（`/bizanalysis`）で、7 つの区分を記入・取り込み・分析する。

| 区分 | 手法（出典） | アプリが計算・判定すること | 生の素材 | パックでの取得 |
|---|---|---|---|---|
| ケイパビリティ | Capability-Based Planning（TOGAF） | 優先度 = 重要度 × max(0, 目標 − 現在の成熟度)（最大 20）。差別化 → 投資、標準 → 標準化・既製品・外部委託、未評価 → 評価 | 中期経営計画、組織と役割の記述、成熟度評価 | `capabilities[].maturity・targetMaturity・importance・role` |
| 業務の属性 | APQC PCF、Business Process Inventory | 工程ごとの属性と業務オーナーの確認 | 規程・手順書・権限表 | `processes` |
| リスクと統制 | ISO 31000、Risk and Control Matrix | 発生可能性 × 影響の行列、統制のないリスク、未評価のリスク | リスク管理表・監査指摘 | `risks` |
| 意思決定 | ステアリングコミッティーの決裁 | エグゼクティブサマリーの「決めていただきたいこと」 | 議題・決裁記録 | `decisions` |
| カスタマージャーニー | Customer Journey Map、Service Blueprint（Shostack）、Moments of Truth（Carlzon） | 感情の折れ線、最初に直す段階（負の真実の瞬間 → 感情 → 声の件数）、顧客課題・業務原因対応表 | 顧客調査・NPS・問い合わせ記録 | `journeys`（`evidenceIds` で requirementEvidence と結ぶ） |
| 変革の定着 | Prosci ADKAR | 阻害点 = 順に最初に 3 以下の要素、打ち手。回答 5 人未満は非表示 | 変革準備度調査の回答（Forms の CSV） | `stakeholders[].adkar`（平均） |
| プロセスマイニング | van der Aalst（Process Discovery・Conformance Checking） | ログの品質、バリアント、遷移の待ち（中央値・P90）、処理時間、手戻り率、適合度と逸脱、工程ごとの件数・待ち、ヒアリングとの突合（±20%） | ERP・CRM・ワークフローのイベントログ | `processMining`（レポートの集計、origin: report） |

設計上の判断:

- **パックを書き換えない**: 画面の編集は Project ごとの保存領域（`bizanalysis.data`）に記入者・日時つきで保存し、Project のファイルの書き出しに含まれる。パックの出典と人の記入を区別するため、項目は出典か記入者のどちらかを必須にした。
- **ログは端末から出さない**: CSV はブラウザー内で解析し、保存するのは集計とファイルの SHA-256 だけ（ケース ID・担当者名は保存しない。担当者は人数だけ数える）。同じログ・同じ対応付けからは同じ結果になる。
- **適合度は簡易な方式**: 工程の `next` とループにある遷移だけを許し、ケース単位で適合を判定する（トークン再生やアラインメントの適合度は計算しない）。逸脱は件数の多い順に 10 件。
- **作りすぎない**: SSC/BPO の Sourcing Case、PMI の移行状態、TDABC 以外のコスト配賦は作らない（判断表に生素材を示す）。

正しさを示すもの: 手で計算できる 4 ケースのログでバリアント・待ち・適合度（75%）・手戻り（25%）・突合が一致すること、Prosci の規則の判定、5 人未満の非表示、保存データに担当者名が含まれないこと（`tests/bizanalysis.test.ts`、`e2e/bizanalysis.spec.ts`）。最終的には、ログと業務オーナーの確認（業務の属性の `confirmation`）が一致することで示される。
