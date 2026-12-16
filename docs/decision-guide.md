# 残タスクの判断資料

作成: 2026-11-09。根拠はすべて [要求定義書](requirements-definition.md) の原文（`L<行番号>`）と、このリポジトリのコード（`ファイル:行`）です。担当者の指名や「確認済み」の記録は、利用者や組織しか作れないため、この資料では作りません（Q-027 の回答 L1336「実際の担当者の指定・確認済み記録は創作しない」）。

## 0. 決定の記録（2026-11-09）

**FR-375 の全タスクへの適用:** 専用の関連付け修復に加え、ほかの自動判定が未充足のタスクでも、開いた時点で仮説と検証案を表示する（タスクを承認済みでも利用できる）。登録済みデータと出典名・説明を対象に Copilot へ根拠の確認を依頼でき、資料の ID と回答の形式・数値を検証する。資料全文や外部 Web は検索せず、共通画面の出典候補は関連するものを優先して最大 30 件とする。Copilot の回答は全体を拒否せず項目単位で検証する（前置き文や形式例の復唱があっても最後の有効な回答 JSON を読む。根拠資料にない数値を含む文、利用できない出典、対象外・重複・不正な貢献案だけを除く）。除いた内容や不足した貢献案があれば、検証結果を添えて最大 2 回 Copilot に修正を依頼し、最も欠けの少ない回答をドラフトにする。除いた件数と修正依頼の回数は画面に示す。一時的な通信失敗（networkError・providerError）は 1 回だけ再試行し、時間切れは再試行しない。ルールのドラフトが保存した操作説明（「残っていたタスクを解決するためのデータのドラフトです」など）は解決案として表示せず、対象データ名を含む具体的な仮案に置き換える。利用できる出典がなくても案は残り、通信失敗で消えない。KPI 貢献は解決策ごとに仮置きの変更案を作り、必要な KPI もドラフトとして用意する。Copilot の貢献推定は検証のうえ未保存の案に反映し、人が編集した値は変更しない。人の入力や成立済みの判定を保護し、既存の承認・再判定を使う。安全な変更が作れない場合と社外向け表示では、データを捏造・露出せず、未解決と確認事項を示す保存可能な文章案にする。出典候補の存在自体は案を裏付ける証拠ではなく、資料を人が確認する。実装: `generalTaskResolution.ts`、`GeneralTaskResolutionDialog.tsx`、`taskDrafts.ts`、`taskDraftCommit.ts`。検証: `tests/task-drafts.test.ts`、`e2e/project-deliverables.spec.ts`。

共通画面で Copilot が選んだ出典候補と案の状態は再読込後も維持し、承認記録に表示可能な候補を残す。人が文章を編集した場合は元の候補との自動対応を解除し、根拠の確認を促す。再生成しても人の文章は保持し、Copilot の案を追加する。

画面と承認記録では、Copilot の提案と、生成 AI の応答を使わずに作った「規則による仮置き」を区別する。仮置き案を承認しても Copilot の推奨とは記録しない。製品名や保存形式としての BAS は変更しない。

**改訂（dlv-trace の規則による仮置き）:** 「経営目標→OKR→KPI→解決策→ユースケースが途切れずにつながっている」（`dlv-trace`）の規則による仮置きは、判定の4種の途切れ（KPI のない解決策、OKR に入っていない KPI、解決策のない KPI、ユースケースのないデジタル解決策）をすべて1つの案で埋める。重なりの大きい既存 KPI・解決策を優先して関連付けと寄与（根拠: 仮定）を作り、候補がなければ仮置きの KPI、OKR（経営目標に紐づく既存 OKR への KR 追加、なければ新規 OKR）、ユースケースを作る。Copilot が失敗・未接続でもこの案の承認で判定が完了する。検証: `tests/task-drafts.test.ts`。

**2026-11-29 の改訂（FR-375）:** ［Copilotで解決］の `kpi-coverage` は、関連する既存 KPI とプロジェクト内の出典を検索し、既存 KPI の登録・根拠のある関連付け・新規 KPI のドラフトを提示する。出典のない可視の課題にも、仮説・仮置きと明記した原因や KPI を作る（D-49 の「出典のない課題を対象外とする」制約を置き換える）。KPI の登録タスクでは画面を開いた時点で BAS の案を表示し、Copilot の失敗でも消さない。承認前は保存せず、承認で課題への関連付けと Project の KPI 登録を両方行い、同じ判定で再検証する。既存の Project の値・OKR・社外向け非表示は維持し、出典や人の合意は創作しない。検証: `tests/project-deliverables.test.ts`、`e2e/project-deliverables.spec.ts`。

利用者の決定と、利用者から「論理的に良いものを選んで完了させる」と任された事項の、選択と実装の場所です。要求定義書の編集者は限定せず、承認条件と変更履歴を維持します。各決定の要求定義書への反映状況は下表に記載します。

**現行ポリシーへの注記（D-26）:** D-1〜D-25 に記録した用途ごとの送信許可・未許可判定や、送信直前の用途別確認は当時の判断履歴です。これらの同意・許可条件は D-26 で置き換えられました。回数・サイズ上限、接続設定、要求ごとのデータ最小化と検証は引き続き有効です（予算は D-38 で廃止。一括作成の 3 用途の回数・間隔・入力の上限は D-41 で廃止）。

| ID | 決定 | 決めた人 | 既決事項への影響 | 実装 |
|---|---|---|---|---|
| D-86 | **本会話の依頼に基づく判断（2026-12-16）。** 利用者本人のペルソナは Project ごとに持ち、Work IQ の組織情報（本人と上長の役職・部署）から規則で下書きを作って本人が確かめる（AI に推定させず、根拠の値と日付を示す）。組織情報の読み取りは Work IQ CLI の `fetch`（`/me`・`/me/manager`）だけで行い、アプリの登録（REST）と Foundry 経由では読み取れないことを示す。決める人（ビジネスの意思決定者）は必須で、既定値は「事業本部長・事業担当役員」。視点は作業する人／決める人の 2 つで、社内向け／社外向けの表示（audience）とは別の設定とする。AI への読み手は依頼文に混ぜず別の項目で送り、中継が固定の指示文に変える（依頼文の行を読む処理を壊さず、利用者の入力を指示として扱わない）。製品要求定義（PRD）の読み手はソフトウェアエンジニアで固定する。 | 本会話の利用者 | D-75 の平易な表現を、選んだ視点の初心者に向けた書き方に広げる。D-41 の上限なしの用途は変えない | `src/state/persona.ts`、`src/modules/project/PersonaFields.tsx`、`src/modules/project/PersonaBar.tsx`、`src/ai/client.ts`（`readerFor`）、`server/relay.ts`（`readerInstruction`・`/relay/workiq/profile`）、`server/workiqCli.ts`（`parseProfileResult`） |
| D-85 | **本会話の依頼に基づく判断（2026-12-16）。** 「なぜ？をたどる」画面の深掘りは、画面を移らずにポップアップで行う。Copilot の下書きは仮説として扱い、分かったことには情報源の番号を必須にし、番号のない事実は「まだ分からないこと」に移す（AI の答えを事実と取り違えない）。情報源のカードに出す文は、回答の中でその番号・URL・題名を持つ文だけから取り、対応が分からないときは文を作らない。情報源は https のリンクと抜き出した文・見つけた日・秘密度ラベルを項目のメモや「なぜ？」の段と一緒に Project に保存する（元の資料の本文は保存しない）。メモは事実・聞いた話・考え・まだ分からないに分け、次にすることは分析者の作業順（なぜを書く→確かめる→根拠を探す→ステップ→成果物→最終成果物）に並べる。社外向けではメモ・調査・情報源を示さない。 | 本会話の利用者 | D-78 の「なぜ？」画面に、メモ・調査・情報源の概略・次の行動を加える。D-41 に従い、下書きの依頼は成果物の下書きと同じ用途（回数・間隔・入力の上限なし）で送る | `src/modules/why/WhyDigDialog.tsx`、`src/modules/why/CitationLinks.tsx`、`src/modules/why/citations.ts`、`src/modules/why/dig.ts`、`src/modules/why/notes.ts`、`src/modules/why/next.ts` |
| D-85 | **本会話の依頼に基づく判断（2026-12-16）。** 同時に多くの画面を開く負荷の高い環境でも、起動と画面表示が遅れたり取りこぼしたりしないようにする。(1) 配信時に画面の部品をキャッシュし、毎回の圧縮をやめる。(2) 起動時の読み込みを少数のまとまり（`ui-vendor`・`app-start`）にする。(3) 開いた URL の画面を最大 1 秒だけ先に読み込んでから描画する（読み込み待ちからの再描画は他の更新のたびにやり直され、数秒止まるため。重い地図・3D 画面は枠を先に出す）。(4) 古い `/ai-settings` は起動時にホーム＋設定画面へ置き換え、1 回の描画で開く。(5) 保存中に届いた別ウィンドウの変更は、保存後に読み直す。(6) すぐ要らない帯・確認は最初の描画の後に回す。 | 本会話の利用者（「エラーになった12個のテストをパスするようにアプリケーションのコードを修正してください」） | テストの待ち時間は変えず、アプリ側で直す。画面の見た目と動作は変えない | `build/assetCache.ts`、`vite.config.ts`（`codeSplitting` の組）、`src/app/modules.ts`（`preloadScreenFor`）、`src/bootstrap.tsx`、`src/screens/SettingsDialog.tsx`（`redirectLegacySettingsRoute`）、`src/data/deviceStorage.ts`（`refreshWanted`）、`src/state/router.ts`。検証: `tests/device-storage-client.test.ts`・E2E 全件の並列実行 |
| D-84 | **本会話の依頼に基づく判断（2026-12-16）。** ［全てのステップに対してCopilotでドラフト作成］に［決めること］の草案を加える。課題ごとに画面と同じ依頼（`decisionDraftPrompt`）を送り、共有できる課題の説明 6 欄だけを「Copilotの提案（未検証）」として埋める。差分更新は空欄、全件更新は未確認の草案だけを作り直し、人の記入・承認済みの問い・採用記録は変えない。決める人・期限・担当・基準の値は人が決めるため作らない。社内限定の課題は送らず件数を示す。また、Project データの草案は、タスクの草案の保存後に対象を決める（先に決めると、タスクの草案が扱う項目まで作って古い草案になるため）。 | 本会話の利用者（「[決めること]の画面のデータを[全てのステップに対してCopilotでドラフト作成]で、ドラフトのデータを作成する機能を実装してください」） | D-41 の上限なし、D-80 の草案と採用記録の区別、AC-1198 の社内限定の除外を保つ。草案の確認は人が［決めること］で行う | FR-411: `decisionReview.ts`（`decisionDraftTargets`・`mergeDecisionDrafts`）、`batchDraft.ts`（`decision` の作業、`runBatchQueue` の順序）、`BatchDraftDialog.tsx`。検証: `tests/analysis-package.test.ts`・`tests/project-batch-draft.test.ts`・`e2e/project-batch-draft.spec.ts` |
| D-82 | **本会話の依頼に基づく判断（2026-12-15）。** アプリ内の AI への送信（Foundry・Copilot SDK・Work IQ の質問・Foundry 経由のツール中継）から、依頼の書き直しの定型文（4 点の提示と書き直し）を外す。この定型文は「4 点と書き直しを示せ」と求める一方、システムプロンプトは「それを出力するな」と求めて矛盾し、Work IQ の回答（根拠）や「done だけ返す」ツール中継に混ざっていた。意図（より大きくではなく、より深く）は、出力させずに作業の仕方としてシステムプロンプトの「深さ」に移す。システムプロンプトは Claude Opus 5.5・GPT-6.2 の公式ガイドに沿って、役割と答えの使われ方 → 共通の根拠・深さ・読み手・出力形式の順にし、各規則を 1 回だけ書き、禁止の羅列を理由付きの指示に改め、strategyOverview にも日英を用意する。送信する本文は、アプリのデータを `<app_data>` で囲んで先に置き、依頼文を後に置く。ステップ成果物の下書きも、マーカー行の後にデータ（`<project_data>`）、その後に指示と出力形式の順にする。実モデル（Foundry gpt-6.2-sol・Copilot claude-sonnet-5.5）で旧新を比べたところ（2026-12-16、同じ入力を各 3 回、アプリの照合と 2 モデルによる伏せ字の一対比較）、形式の崩れと定型文の混入はなくなったが、本文に ID が増え、記録の状態の格上げ（例: 決定を「経営判断」と書く）が見られたため、共通の規則に「状態と決めた人はそのとおりに書く」「言い切るのは根拠が示す範囲だけ」「計算値は式と入力値を添える」「人が読む文では ID ではなく名前」を加えた | 本会話の利用者（「アプリケーションのプロンプトを監査」「モデルを妨げるすべてを削除」「Opus 5.5 の公式ガイドと GPT-6.2 の公式ガイドに従って書き直し」） | 人がコピーして M365 Copilot に貼るプロンプト（パック作成・企業の基点・修正依頼・指示書・業務分析パッケージ）には、利用者の指定どおり定型文を残す。マーカー・出力形式（JSON・「### 見出し」）・列挙値・ID・アプリ側の照合は変えない。`stripPromptScaffolding` は古い回答の安全網として残す | `server/relay.ts`（`systemPromptFor`・`GROUNDING`・`DEPTH`・`PLAIN_WRITING`・`OUTPUT_FORMAT`・`userMessageFor`）、`server/workiq.ts`・`workiqCli.ts`・`workiqFoundry.ts`、`src/ai/client.ts`（入力量の見積もり）、`deliverableDraft.ts`（`draftPrompt`）、`stepBrief.ts`・`solutionDraft.ts`・`taskResolution.ts`（強調表現）。検証: `tests/ai-relay.test.ts`・`tests/workiq-foundry.test.ts`・`tests/ai-core.test.ts` |
| D-81 | **本会話の依頼に基づく判断（2026-12-15）。** ステップごとに問い、図 1 つ、元資料・入力への導線、判断メモの順にする。メモの欄を別に持たず、正式な成果物の欄を共有する。Copilot の問いと資料・草案の作成は分け、問いに採用・承認の動作を持たせない。 | 本会話の利用者 | D-52 の初期表示から重複する数値カードを外す。詳細分析・試算・完了条件・業務分析レポートの形式は保つ。 | FR-410: `StepCockpit.tsx`・`StepDashboardScreen.tsx`・`StepBriefPanel.tsx`・`StepArtifact.tsx` |
| D-80 | **本会話の依頼に基づく判断（2026-12-15）。** 課題単位の判断を画面とレポートで共有する。候補の試算は単体で現状維持と比較し、候補同士の額は合計しない。出典登録・人の承認・草案は根拠の照合とは区別する。PRD の添付は採用を記録し、開発・設定が必要と人が確認した案に限る。社外版は判断メモと採用記録を除く。 | 本会話の利用者 | 補助資料は残し、最初の判断と明細を分ける | FR-409: `decisionReview.ts`・`DecisionScreen.tsx`・`decisionReport.ts`・`analysisPackage.ts` |
| D-79 | **本会話の依頼に基づく判断（2026-12-15）。** 結論と次の一手、判断に必要な注意点は先に示し、補助の発見・順位の一覧は操作で開く。成果物画面では確認の助言と優先順位の参考を一つにまとめ、閉じていても確認事項の件数を示す。結論や集計値を無関係な項目に結び付けず、指定された項目が見つからない場合は別の項目へ置き換えない。共通メニューは補助画面を用途ごとにまとめ、レポートは最初に判断の要点を示し、詳細とのつながりを残す。 | 本会話の利用者 | D-77 の情報を減らさない方針を維持 | FR-408: `StrategyOverview.tsx`・`StepCockpit.tsx`・`DeliverablesScreen.tsx`・`stepBrief.ts`・`why/graph.ts`・`App.tsx`・`analysisPackageHtml.ts` |
| D-78 | **本会話の依頼に基づく判断（2026-12-15）。** 「なぜそうなっているか」は、決まった規則で作るつながり（課題・原因・KPI・解決策・情報源・目指す姿）を 1 段ずつたどる形で示す。AI には作らせず、同じデータからは同じつながりになる。1 画面に出すのは中心の 1 項目と、その理由・影響を各 3 件までとし、量が多いときは「全体の地図」に引いて見る。5 回のなぜは原因ごとに人が書き、確かめ方（聞き取り・データなど）か情報源がない段は仮説のまま確定できない（思い込みの連鎖を防ぐ）。専門用語は括弧の中を 1 段小さい補足として示し、本文は現場の言葉にする（D-75 を表示の形まで広げる）。 |
| D-77 | **本会話の依頼に基づく判断（2026-12-14）。** 画面をさらに簡潔にするため、データと機能は減らさず、画面の項目ごとに「削る・短くする・折りたたむ・統合する」のどれかを決める。基準は「その画面の利用者が 5 秒で、何の画面で次に何をするかが分かるか」とし、全画面の表示文字数・80 文字を超える文・上部の固定領域の高さを測って前後で比べる（[ui-simplification-plan.md](ui-simplification-plan.md)）。同じ情報の重複表示は 1 か所に寄せる: 次のタスクは上部の帯の「次にやること」だけに示し（メイン画面の「次に行うべきタスク」を削除。FR-186 の「次にやること」は帯で満たす）、経営目標 → 解決策のつながりはメイン画面の戦略マップだけに示す（帯の件数の列を削除）。架空のサンプル企業ではニュースを検索しないため、説明だけのニュースの行を出さない。図の拡大・移動・キーボードの説明は「操作方法」にたたむ（読み上げの説明 aria-describedby は保つ）。長い説明文は 1〜2 文にし、理由・出典は「なぜ」の補足や用語の括弧に回す。英語の文言・テストの ID・保存データは変えない | 本会話の利用者（「更にシンプルなUIや表現にするための改善案を詳細に立案して、一つ一つのデータや画面項目について改善案を立案して、実装をしてください」） | D-75 の平易な言葉を、量と配置にも広げる。FR-400 の「ソフトウェアの要否」の 3 つの表現を短くする（システム不要・Copilot で足りる（開発なし）・開発が必要）。全画面で同じ表現である点は変えない | FR-406: `src/ui/HowTo.tsx`・`NewsFeedBar.tsx`・`StrategyOverview.tsx`・`deliverablesUi.tsx`（StepTodoBand）・`StrategyMap.tsx`・`ProcessMap.tsx`・`BoardScreen.tsx`・`WorkspaceScreen.tsx`・`stepBrief.ts`、`src/i18n/*.ja.ts`。検証: `e2e/project.spec.ts`・`e2e/project-deliverables.spec.ts`・`e2e/company-news.spec.ts`・`e2e/visuals.spec.ts`・`tests/news-feed.test.tsx` |
| D-76 | **本会話の依頼に基づく判断（2026-12-13）。** 分析の結果は「断定」ではなく「気づき」として示す。結果の 1 文は事実と可能性（〜かもしれません）を分けて書き、「〜が向きます」「〜すべき」とは書かない。結果ごとに「誰が」別の問い（経営者 3・業務改善の担当者 2・開発・IT部門 2）を出し、答えは利用者が手で入力する（AI に代わりに答えさせない）。問いは経営者を長く務めた人の視点（ランナーズ株式会社のブログ全 271 本）を言い換えて作り、本文は引用せず、題名と URL を出典として添える。答えは分析に保存し、内部向けの成果物と AI への依頼には「人の見立て」として含め、外部向けの書き出しからは除く。経営の用語 16 語を用語集に加える | 本会話の利用者（「このアプリケーションは『断定』をするのではなく、ユーザーに『気づき』を提示する事が重要」「それぞれの分析結果について、…追加の質問を作成して、それを手入力することも重要です」） | 分析の結果の文言が変わる（キーは不変）。分析のタイルに「気づきと問い」の欄が加わる。既存のデータは `reflection` が無くても読める | FR-405: `src/modules/project/reflection.ts`・`ReflectionPanel.tsx`・`AnalysisScreen.tsx`・`model.ts`・`exportFormat.ts`・`deliverableDraft.ts`、`server/relay.ts`（PLAIN_WRITING）、`src/i18n/plainTerms.ts`。検証: `tests/reflection.test.ts`・`e2e/project.spec.ts`（FR-405） |
| D-75 | **本会話の依頼に基づく判断（2026-12-12）。** 画面と成果物の日本語は「誰が」の人（業務の企画・改善の担当者、経営層、開発チーム）に伝わる言葉を主にし、専門用語は括弧で補う（「ここを超えないと商売にならない点（損益分岐点）」）。言い換えは用語集 `src/i18n/plainTerms.ts` の 1 か所で定め、テストで全文字列を検査する。KPI・OKR・ユースケース・仮説・ドラフトなど業務で日常的に使う語は対象にしない。内部のデータ・計算・キー・英語の表示は変えない（英語は今回の対象外）。成果物は本文を平易にしたうえで、使った専門用語だけを末尾の「用語の説明」に載せる（取り込みで読み戻す `exportFormat.ts` の Markdown には付けない）。AI には共通の指示で同じ書き方を求め、ID・引用・数値・固有名詞・JSON のキーは変えさせない。AI への依頼文・サンプルデータ・出典の要約は対象外 | 本会話の利用者（「画面には、もっと簡潔に、誰がの人たちがわかる表現と専門用語で補えるような情報を出力するようにしてください。成果物も、同じ表現にしてください」） | 画面の日本語の文言が変わる（キーと置き換え変数は不変）。E2E の文言の期待値を更新 | FR-404: `src/i18n/plainTerms.ts`、`src/i18n/ja.ts`・`src/i18n/modules/*.ja.ts`、`server/relay.ts`（PLAIN_WRITING）、`solutionDocs.ts`・`reportRequirements.ts`・`analysisPackageRender.ts`・`analysisPackageHtml.ts`・`DeliverablesScreen.tsx`・`valueHtml.ts`・`stepBrief.ts`。検証: `tests/plain-terms.test.ts` | **本会話の依頼に基づく判断（2026-12-11）。** 「はじめに」「分析」配下のデータの欠損・不足・矛盾は、新しい保存先を作らず、画面別の 1 つのレビュー（`proj.projectDataDrafts`）にドラフトとして集め、承認・編集の時に各画面の既存の保存先と検証で確定する（同じデータを二重に持たない）。対象ごとに安定した ID と作成時のデータ（ベースライン）を持ち、承認時に作業先・パック・言語・表示対象・ベースライン・保存済みの内容が一致する場合だけ書く。実測値・取引・契約・座標・参照・カタログのメタデータ・ケイパビリティの成熟度は、推定で埋めると事実と誤認されるため Copilot に作らせず、確認する資料を示して人の編集で確定する。一括作成の業務プロセスも、FR-376 の「利用者は承認か編集だけ」に合わせて生成時に保存しない。一方、原文と一致した事業目標の登録（FR-367・D-42）は利用者が「そのまま登録」と明示した規則のため変えない。編集せずに承認した分析の項目は、各画面の承認（`approveAnalysisDraft`）と同じく Copilot の作成として残す | 本会話の利用者（依頼「［はじめに］［分析］の全てのデータについてもドラフト版を作成してください」「私は全てについて『承認』か『編集』して、データを確定するだけになります」） | FR-399 の承認対象と順序にプロジェクトデータを加える（業務プロセスを先に）。FR-380 の一括作成での業務プロセスの保存は、承認時に行う。D-42 は変更しない | FR-403: `src/modules/project/projectDataTargets.ts`・`projectDataDrafts.ts`・`ProjectDataReviewDialog.tsx`・`batchDraft.ts`・`BatchDraftDialog.tsx`・`approveAllDrafts.ts`・`global.tsx`・`stores.ts`。検証: `tests/project-batch-draft.test.ts`・`tests/approve-all-drafts.test.ts`・`e2e/project-batch-draft.spec.ts` |
| D-73 | **本会話の依頼に基づく判断（2026-12-08）。** 前回作らなかった 5 つを作る。編集は FR-380・FR-386 と同じく Project ごとの保存領域に置きパックを書き換えない（パックの出典と人の記入を混同しないため、項目は出典か記入者のどちらかを必須にする）。プロセスマイニングは外部のツールや AI に送らずブラウザー内で決定的に計算し、集計とファイルの SHA-256 だけを保存する（ケース ID・担当者名は個人情報になりうるため保存しない。担当者は人数だけ数える）。適合度は工程の next とループを許す遷移とする簡易な方式（トークン再生やアラインメントはしない）で、逸脱の上位を示す。ヒアリングとの突合は ±20%（RECONCILE_TOLERANCE と同じ）。ADKAR は Prosci の阻害点の規則（最初に 3 以下）に従い、回答 5 人未満のグループは匿名性のため表示しない。ヒートマップの優先度は重要度 × 成熟度の差で、差別化か標準かで打ち手を変える。パック作成の Work IQ 検索に transformation 区分を足し、パックには集計だけ（processMining は origin:report）を入れる。比較と設計は [business-analysis-package-study.md](business-analysis-package-study.md) §9 | 本会話の利用者（「作成してください。Projectパックでも、この情報の作成に必要なデータを取得するようにしてください」） | パック作成の Work IQ 検索が 1 区分増える。D-72 の「画面の編集機能を作らない」を本判断で置き換える。業務分析データは FR-401 と同じく社外秘 | FR-402: ``src/modules/bizanalysis/``（mining・insights・fields・store・BizAnalysisScreen・MiningImport・views・demo）、``src/modules/project/analysisPackageBa.ts``、``src/data/extensionSchemas.ts``、``server/workiq.ts``、``packGenerate.ts``、``docs/copilot-customer-pack-prompt.md``、``tests/bizanalysis.test.ts``、``e2e/bizanalysis.spec.ts`` |
| D-72 | **本会話の依頼に基づく判断（2026-12-08）。** 業務分析ドキュメントは、調査レポートの 13 シナリオすべての文書（100 を超える）を作らず、標準最小セット 8 文書と、AI を使う施策があるときだけ AI の 3 文書に絞り、ほかのシナリオは判断表（12 行）に状態と次に集める生素材として示す（「より大きく」ではなく「より深く」、調査レポート §8 の「作りすぎない」）。文書は生成 AI に書かせず既存のデータと計算から決定的に作り、値ごとに根拠区分を付け、言えない項目は【要記入】と生素材・入力場所にする（推定で埋めない）。足りない項目（ケイパビリティ・工程の属性・リスクと統制・意思決定）は画面の編集機能を作らず Projectパックの任意項目 `extensions.businessAnalysis` とし、パック作成と Copilot の追加取得プロンプトで一次資料から取る。そのため、これまで要求定義の画面だけで使っていた Work IQ の rules・voice の検索をパック作成にも加える（検索が 2 区分増える）。リスクの発生可能性・影響は資料の評価だけを受け付け任意とする。AI ユースケースは種類（プロンプト・エージェント）だけでなく、AI 製品（Copilot・Foundry・Azure OpenAI・Azure AI・Azure Machine Learning）を使う施策も含める。保存は File System Access API で保存先を選べるようにし、使えないブラウザーではダウンロードにする。社外向けでは社外秘の拡張を使わない。比較分析は [business-analysis-package-study.md](business-analysis-package-study.md) | 本会話の利用者（「この調査レポートで定義されているドキュメントを、Rich な HTML と Markdown の双方の書式で作成して私が任意の場所に保存できるようにしてください」） | パック作成の Work IQ 検索が rules・voice の 2 区分増える（D-14 の区分ごとの検索の方針は維持）。既存の画面・要求定義書・Copilot 指示書は変えず、ソフトウェアの一括書き出しに 3 ファイルを足す。既存のパックは任意項目がなくても読み込め、文書は【要記入】を示す | FR-401: `src/modules/project/analysisPackage*.ts`・`AnalysisPackagePanel.tsx`・`saveFile.ts`・`src/data/extensionSchemas.ts`（BusinessAnalysisExtension）・`verify.ts`・`packGenerate.ts`・`docs/copilot-customer-pack-prompt.md`（3）、`tests/analysis-package.test.ts`、`e2e/analysis-package.spec.ts` |
| D-71 | **本会話の依頼に基づく判断（2026-12-04）。** 解決策の「ソフトウェアの要否」は種類から 1 つに決め（業務・組織・設備・外部 → 不要、プロンプト → Microsoft 365 Copilot にプロンプトだけで開発なし、アプリ・AI エージェント → 開発・構成）、全画面と文書で同じ表現で示す。2 択ではなく 3 つにするのは、プロンプトは既存のソフトウェアを使うが何も作らないため。推定の種類は選ぶ順序の段に従わせ、業務の変更の種類には語から開発の対応策を推定しない（監査で見つけた食い違いの是正）。プロンプトの実行場所はモデルに選ばせず、4 つの問いの答えからアプリが決める: 1 つでも「はい」なら Cowork、なければ Chat（作業に足りる最小の機能を選ぶ。選ぶ順序と同じ考え方）。問いは Microsoft Learn の比較（Chat は 1 つの会話で出力を作る、Cowork は複数の手順を本人に代わって行う）と Cowork の機能（送信・投稿・会議の設定、ファイルの作成と編集、定期・イベントでの実行）から取る。未確認は「いいえ」とみなし、未確認であることを示す。AI エージェントとの境界は、Cowork が本人の権限で本人のために動くのに対し、他の人や業務のために作る・Microsoft 365 外のシステムにつなぐ・人の承認なしに決めるものをエージェントとする | 本会話の利用者（「Microsoft 365 Copilot Chatだけでいいのか、Microsoft 365 Copilot Coworkで行った方がいいのかを提示して、その提示の論理的かつ明確な理由も提示する」） | 種類の推定が変わる（Copilot だけの解決策はプロンプト、業務をなくす候補は業務プロセス）。人が確定した種類は変えない。Cowork の前提（Microsoft 365 Copilot ライセンス・管理者の有効化・利用量課金）と、使えないときの Chat と手作業による代わりの手段を必ず示す。出典: https://learn.microsoft.com/copilot/cowork/cowork-faq 、https://learn.microsoft.com/copilot/cowork/ 、https://learn.microsoft.com/copilot/cowork/get-started 、https://learn.microsoft.com/copilot/cowork/cowork-admin-governance | `src/modules/project/copilotSurface.ts`（decideSurface・checkSurfaceAnswers・inferSurfaceAnswers・surfaceText）・`strategy.ts`（softwareNeed・solutionType・surfaces）・`actionPlan.ts`（inferActions）・`solutionDocs.ts`（copilotSurface 節・NEED_OF_KIND）・`solutionDraft.ts`・`copilotInstruction.ts`・`SoftwareNeed.tsx`・`StrategyPanels.tsx`・`SolutionDraftReview.tsx`・`StepDashboardScreen.tsx`、`tests/solution-draft.test.ts`、`e2e/project-solution-draft.spec.ts` |
| D-70 | **本会話の依頼に基づく判断（2026-12-03）。** ［全てのドラフトを承認］は新しい承認の規則を作らず、ドラフトの種類ごとに既存の承認処理を依存の順（要約 → 戦略の全体像 → 診断 → 施策 → 顧客の目標 → KPI/OKR → 記入欄 → タスクの推奨案 → ユースケース → タスクのドラフト）に呼ぶ。各ドラフトは別のドラフトが未承認の時点のデータを基準に作られているため、判定は承認前の 1 つの時点でまとめて行い、確定時は内容が確認時から変わっていないことだけを確かめる（先の承認で基準が動いたことを理由に後のドラフトを落とさない）。タスクのドラフトだけは他の承認の結果で完了が変わるため最後に判定し直す。他の承認で完了したタスクのドラフトは、適用すると完了させたデータを重複・上書きしうるため承認せず、理由つきで残した件数に含める（黙って数から外さない）。人の入力の上書き・完了の後退・古い・言語違い・人の確認が必要なドラフト（D-67）は承認せず理由を示す。承認後に要約の元データが変わることは隠さず件数を示す | 本会話の利用者（「全てのドラフトデータを『承認』の状態にする機能を実装して、［タスク］の［全てのステップに対してCopilotでドラフト作成］の次に配置」） | FR-376 のタスクの一括承認（［すべてのドラフトを承認］）はタスクのドラフトだけを対象とし、残す。D-50（完了の後退をしない）と D-67（変わった全体像は人が確認）を一括承認にもそのまま適用する | `src/modules/project/approveAllDrafts.ts`（planApproveAll・approveAllDrafts）・`ApproveAllDialog.tsx`・`deliverablesUi.tsx`（liveCheckContext・StepTodoBand）・`stores.ts`・`global.tsx`、`tests/approve-all-drafts.test.ts`、`e2e/project-batch-draft.spec.ts` |
| D-69 | **本会話の依頼に基づく判断（2026-12-01）。** 解決策は課題ごとに 1 件ではなく、選ぶ順序の段に置いた複数の候補として作り、ステップ 4/5 ソリューション作成の画面に課題 × 原因 × 7 段の表で示す（行は課題の優先順、①業務をなくすの列を強調）。業務をなくす案は止められる業務ごとに別の候補とし（最大 3 件）、5 つの問い・止める業務・止めて確かめる方法がそろったものだけを採る。成立しないときはルールの「止める試行」を仮で加え、①を空のまま通さない（なくせない理由が事実で示されたときだけ省く）。実現性は 1〜5 で候補ごとに理由とともに持ち、★推奨は実現性 3 以上で最も前の段とする（実現性が低いなくす案も捨てずに残す）。人が段・理由・実現性を編集できる | 本会話の利用者（「特に『業務をなくす』を1つでも多く導出できるように、解決策を実現性も加味して複数作成する」「解決策のこの分類を最適な画面に表示」） | D-66 は 1 つの解決策の中で段を判定する。D-69 は課題の候補を段ごとに並べるため、両方を残す（候補が D-66 の種類と全節のドラフトの対象になる）。D-66 ではルールで順序を補わないとしたが、D-69 の「止める試行」は判断ではなく問いを残す仮の候補で、仮と表示して人の確認を求める。推奨の閾値 3 は「判断と数か月で始められる」水準。監査（2026-12-03）で、段と理由がそろえば①を検討しなくても sol-ladder が完了していた欠陥を見つけ、①の候補か「なくせない理由」の明記を完了の条件に加えた（理由の判定は見出しの行で行い、パックの取り込みの依頼にも同じ書き方を指示する）。デモには①の実例として「保守部品の都度請求をやめる」（sol-stop-parts-billing、実現性 4、★）を課題 issue-cash に加え、5 つの問い・止める業務・止めて確かめる試行（init-sb-trial）・価値（val-demo-sb-*）をそろえた | `src/data/schema.ts`（SOLUTION_RUNGS・rung・rungReason・feasibility・feasibilityReason）・`src/modules/project/solutionLadder.ts`（ladderWalked・byLadder・recommendedCandidate）・`taskDrafts.ts`（solutionsDraft・ladderDraft）・`stepDashboard.ts`（ladderRows）・`SolutionLadderPanel.tsx`・`deliverables.ts`（sol-ladder）、`tests/task-drafts.test.ts`、`tests/solution-draft.test.ts`、`e2e/project-step-dashboard.spec.ts` |
| D-68 | **本会話の依頼に基づく判断（2026-12-01）。** ［Copilotでドラフト作成］の「不足」の定義を単位ごとに 1 つ決め、ステップのドラフトと一括作成で共有する。節は人が入力した、または表示中の言語で保存したドラフトがあるとき、タスクの提案は承認済みかドラフトがあるとき、一括作成の項目は出力が人の入力・承認、または現在と同じ元データ（言語・相手・元データの写し）で作られたドラフトとして存在するときに「既存」とし、差分更新はそれ以外だけを送る。既定は差分更新とする（作業の上書きと不要な送信を避ける）。全量更新は従来どおり未承認のドラフトを置き換え、人の入力・承認は変えない。KPI/OKR は差分更新では既存のドラフトを残して不足を補い、全量更新では候補から選び直す。既存の内容は参考として依頼に含め、新しい節が矛盾しないようにする | 本会話の利用者（「既存の入力分の不足だけを作成する`差分更新`と、全てのデータを再作成する`全量更新`」） | 従来の作成は常に全量更新だった。差分更新で既存の内容を参考として送っても、送るのは送信の同意（D-26）の範囲内のデータで、社外向けでは送らない。元データが変わった項目は省略しない（作り直しが必要なため）。KPI/OKR とタスクは数が多く部分的に作成済みのことが多いため、項目ごとの省略ではなく不足分の追加とする | `src/modules/project/deliverableDraft.ts`（draftDiff・draftUnits・draftParts・依頼の参考行）・`batchDraft.ts`（mode・skipped・保存の統合）・`BatchDraftDialog.tsx`・`deliverablesUi.tsx`（DraftDialog）・`DraftModeChoice.tsx`・`kpiAutoDraft.ts`（fresh）・`taskDrafts.ts`（keep）、`tests/project-batch-draft.test.ts`、`tests/task-drafts.test.ts`、`e2e/project-batch-draft.spec.ts`、`e2e/project-deliverables.spec.ts` |
| D-67 | **本会話の依頼に基づく判断（2026-12-01）。** 戦略概要のドラフト（未反映）は、作成時の元データの写しと現在のデータを比べる 3 点比較で確定の可否を決める。D-24 の「元データが変わったドラフトは確定できない」を緩め、①言語の違い、②ドラフトが書き換える項目（本文・関連KPI/課題・影響・実現性）が作成後に変わった・項目が消えた、③目標→課題のリンクが変わった、④現在のデータでは提案が成立しない、⑤写しが読めない、のいずれかだけを確定できない競合とし、理由を項目名つきで示して再生成を促す。それ以外の変更（KPI・成果物・他の項目など）は変わった領域を示し、利用者が確認のチェックを入れたら確定できる。確定・保存・再生成・破棄はドラフトの先頭と末尾の両方に置き、結果の通知は操作した場所に 1 か所だけ出す | 本会話の利用者（「ドラフト（未反映）のデータに対して［確定］あるいは［保存］をする機能を画面内に実装」） | 全ステップの一括ドラフトでは後の確定で元データが必ず変わり、全体比較では確定できないドラフトが生まれていた。確定は書き換える項目だけを上書きするため、他の項目の変更は保たれる（git の rebase と同じ考え方）。リンクは確定で置き換えるため、変更があれば競合とする | `src/modules/project/overviewModel.ts`（checkOverviewDraft）・`StrategyOverview.tsx`（競合・変更の表示、上下の操作）、`tests/strategy-overview.test.ts`、`e2e/ai.spec.ts` |
| D-66 | **本会話の依頼に基づく判断（2026-12-01）。** 解決策のドラフトは、種類を決める前に「選ぶ順序」（①業務をなくす → ②簡素化・標準化 → ③環境・仕組みで防ぐ → ④既製品を買う・使う → ⑤ローコード・AI で作る → ⑥個別に開発する → ⑦外部に任せる）を①から飛ばさずに判定させ、最初に採用した段で止める。①は 5 つの問い（使う人がいるか・止めたら何が起きるか・法令/契約の義務か・失敗需要か・重複か）すべてに答え、残すと判断しても、なくせる部分と止めて確かめる方法を書かせる。各段には採らない理由を必須とし、採用した段が種類と合わないもの・理由のないものはドラフトとして使わない（修正の依頼を最大 2 回、それでも成立しなければ失敗として示し、ルールでは埋めない）。人が確定した種類は変えず、より手前の段で足りる場合だけ見直しの提案として示す。会話・教育だけを解決策にはせず、採用した段を定着させる補助として書く | 本会話の利用者（「なるべく『業務をなくす』を明確な理由とともに設定をしたい。［選ぶ順序］は最高に重要」） | 従来のプロンプトの「最も単純な種類を選ぶ」の一文を置き換える。順序は判断なので、D-49・FR-394 のようなルールによる仮の補完はしない。根拠: ECRS（ILO 作業改善）、Hammer（1990）"Don't Automate, Obliterate"、Seddon の失敗需要、NIOSH の対策の階層、ISMP の対策の強さの序列 | `src/modules/project/solutionLadder.ts`・`solutionDraft.ts`（ladder の検証・修正依頼・モック）・`SolutionDraftReview.tsx`（LadderView）・`solutionDocs.ts`（節 ladder）・`taskDrafts.ts`（solutionsDraft）、`tests/solution-draft.test.ts`、`e2e/project-solution-draft.spec.ts` |
| D-65 | **本会話の依頼に基づく判断（2026-11-30）。** ユースケースの UI モックは、Copilot に HTML・コードを書かせず、決められた部品の JSON（スキーマで検証）を返させてアプリの部品で描く。使われる経路（業務アプリ・チャット・モバイル・ダッシュボード・通知）をパターンとして選べ、既定は Copilot が選ぶ「自動」。AI の用途は既存の `deliverableDraft`（D-41 の上限なし）を使い、中継は変えない。AI を使わない従来の簡易モック（FR-043）は残す | 本会話の利用者 | 生成した HTML を iframe で表示する案は、スクリプト・外部読み込みの安全確認と axe・日英の保証ができないため採らない。部品で表せない凝った見た目は対象外 | `src/modules/usecases/uiMock.ts`・`UiMockView.tsx`・`UseCasesScreen.tsx`（MockTab）、`tests/usecase-ui-mock.test.ts`、`e2e/usecase-ui-mock.spec.ts` |
| D-64 | **利用者の依頼に基づく判断（2026-11-29）。** 全タスクを、入力不足や未決事項があっても明示承認で完了できるようにし、取り消しと入力先へのリンクを常時示す。実際の自動判定・人の確認は別に残し、未充足を警告して引き継ぐ。社内向け本番開発要求定義書に全タスクと入力資料を情報源として残す | 本会話の利用者 | 承認を自動判定の合格や人の合意と扱う案は、未解決の隠蔽や架空の合意につながるため不採用。ステップ完了は要求定義書の完成を意味しない。分類が確認できない情報は社外向けから除く | `deliverables.ts`・`deliverablesUi.tsx`、`handoff.ts`・`HandoffPanel.tsx`、`productionRequirements.ts`・`ActionPlanPanel.tsx`。検証: FR-387 の単体・画面テスト |
| D-1 | 段階的な許可の第 1 行「現状の説明（`explain`）× Microsoft Foundry」だけを許可。他の 15 行は、第 1 行の実測（D-8）と見直しまで TBD（D-9 で 1 行追加） | 利用者が AI に一任 | Q-118 に許可行が 1 行できる | `src/ai/policy.ts` の `C03_TABLE`、中継の転送（`server/relay.ts`） |
| D-2 | internal の情報も外部へ送ってよい | 利用者 | **Q-055（internal は Foundry に送らない、L1351）と Q-119 の一部を改める。** 社外向け表示での非表示（FR-002・FR-117）は変わらない。D-26 により、AI リクエストに含まれる人物情報を含むデータは AI 設定で一括同意できる | `src/ai/redact.ts`。各 AI リクエストに含める情報を最小化する |
| D-3 | **【D-38 で廃止】** 月の総予算は 100,000 円の 1 つの枠。後で変更する可能性がある | 利用者 | PARAM-117 と PARAM-120 を 1 つの枠にする（推奨の「内枠」ではなく、利用者の決定） | 設定画面で変更可。`AiRuntimeSettings.monthlyBudgetJpy` |
| D-4 | 契約・権利の処理は、アプリの起動前に済んでいる前提。画面に警告を表示する | 利用者 | Q-027・Q-054 の「確認・記録」はアプリの外で行う前提になる | AI の接続設定・実接続中のバナーに警告。送信時の確認画面は D-25 で廃止 |
| D-5 | 中継の保護を、Azure への展開に備えて変更できるようにする。既定は推奨の値。CSP を承認 | 利用者 | P-05 を既定値として採用。CSP の 2 つの例外（`style-src 'unsafe-inline'`、`img-src data: blob:`）を承認 | 環境変数（[relay-config.md](relay-config.md)）、`build/csp.ts` |
| D-6 | P-01（旧設定の非破壊の移行）を承認 | 利用者 | — | AI の接続設定の画面 |
| D-7 | P-03（削除と保持）を承認。推奨の保持期間（利用量の記録 13 か月、削除は明示操作だけ。**記録の保持期間・削除の操作は D-38 で廃止**） | 利用者 | — | 設定画面の「データの保持と削除」、AI の接続設定の画面の記録の削除 |
| D-8 | P-04 と追加 2 点（操作ごとの判定の基準、測定中は他の負荷を流さない） | 利用者 | — | `src/config/measurement.ts`、`npm run measure`、`npm run kpi1`、[measurement-plan.md](measurement-plan.md)、性能試験の直列実行 |
| I-1〜I-6 | 推奨の選択肢 | 利用者が AI に一任 | — | 下の §4 の各行 |
| D-9 | 当初は `deliverableDraft` を独立した未承認用途とした。後の D-23 がこの用途に限って実接続を許可 | 利用者が AI に一任（選択肢の比較は §0.1）、後に明示許可 | 現在の条件は D-23 と §3.1 | `src/ai/policy.ts` の `C03_TABLE.deliverableDraft`、`src/modules/project/deliverableDraft.ts` |
| D-10 | サンプルの数値の食い違いは、KPI（担当者・出典・期間がある値）を正として文章の側を直す。再発を防ぐため、現状分析の自動判定に「数値の照合」を加える | 利用者が AI に一任（§0.1） | なし | `src/data/sample.ts`（issue-cash）、`src/modules/project/discussion.ts`（rec-demo-1）、`deliverables.ts` の `asis-reconcile` |
| D-11 | 投資回収の判定は構築期間を含め、上限は Project ごとに設定できる（既定 3 年はアプリの仮定と表示し、設定した人と日付を残す）。ToDo 帯を自動で開く条件は、画面の高さ 900px ではなく、固定の領域（開いた一覧を含む）が画面の高さの 35% 以内のとき | 利用者が AI に一任（§0.1） | なし | `deliverables.ts` の `paybackYears`・`paybackLimit`、`DeliverablesScreen.tsx` の「判定の基準」、`deliverablesUi.tsx` の `shouldAutoExpand` |
| D-12 | **利用者の決定（2026-11-10）。** Projectパックをアプリ内で生成AIに作らせる用途 `packBuild` を、設定済みの接続先（Azure の Microsoft Foundry、または GitHub Copilot）で許可する。費用は月 100,000 円まで（D-3 の 1 つの枠） | 利用者（依頼「設定済みのLLM(AzureもしくはGitHub Copilot)を使ってください」「予算は100,000円/月まで許可します」） | C-03 の許可行が 2 行になる（`explain`・`packBuild`）。`explain` は Foundry だけのまま。§3.1 への行・FR-311・PARAM-145〜149 の正式な反映は未完了（下の §0.2） | `src/ai/policy.ts` の `C03_TABLE.packBuild`、`src/modules/project/packGenerate.ts`、`PackGenerateDialog.tsx`、中継（`server/relay.ts`・`copilot.ts`・`site.ts`） |
| D-13 | **2026-11-11、利用者の接続設定改善依頼に基づく実装判断。** Foundry の `connectionTest` を固定の合成文だけで許可し、応答を検証してから保存する。顧客・Project・資料は送らない。API キー・単価・費用への同意を先に用意し、出力 256 トークン、30 秒、5 秒間隔、本日 30 回、D-3 の共通予算の範囲とする | 利用者の依頼「Microsoft Foundryに接続ができない設定を入力しても意味がないので、アプリケーションのLLM接続設定を変更してください」に対する実装判断 | C-03 の許可は `explain`・`connectionTest`・`packBuild` の 3 行。テストは設定の専用経路だけで行い、任意の文の送信には使えない。§3.1 への反映は未完了 | `src/ai/foundry.ts`、`settingsStore.ts`、`AiConnectionForm.tsx`、`server/relay.ts`。旧保存値は非破壊で「接続未確認」とし、キーまたは設定の変更で検証を無効にする |
| D-14 | **利用者の決定（2026-11-11）。** 「Copilot で作成」（FR-311・`packBuild`）で、接続先が **Microsoft Foundry のときだけ** Microsoft Work IQ から社内情報を取得して資料に加える。BAS（中継プロセス）が Work IQ の REST API（`https://workiq.svc.cloud.microsoft/rest/conversations` → `/{id}/chat`、Web のグラウンディングは無効）を直接呼ぶ。認証は利用者のアプリの登録（パブリック クライアント、委任 `WorkIQAgent.Ask`）によるデバイス コードのサインインで、リフレッシュ トークンは中継の暗号化保管庫だけに置く。Work IQ へ送るのは企業名・Project 名・目的・重点・基準日から中継が作る固定の質問 1 回。回答と引用は `internal`・`origin: m365` の出典 `source-workiq-1` として Foundry に送る。GitHub Copilot SDK のときは画面に出さず、中継も拒否する（`foundryOnly`。2026-11-19 の追記で変更）。失敗は生成記録に残して作成を続ける。**追記（利用者、2026-11-11）:** テナントがカスタム アプリへの管理者の同意を出せない制約は変えられないため、既定の接続方法を **Microsoft の Work IQ CLI（`@microsoft/workiq`）をローカルの MCP stdio サーバーとして中継が起動する方式**にする。CLI 自身のサインイン（Microsoft 公開のクライアント、Windows の WAM）を使い、読み取り専用の `retrieve`（strategy `grounding`）だけを呼ぶ。EULA への同意は利用者が画面で行い、BAS は代行しない。REST のアプリ登録方式は選択肢として残す。**追記（利用者、2026-11-19）:** 接続先が **GitHub Copilot SDK のときも** Work IQ を使える（Copilot では必須ではない。Foundry では従来どおり必須）。**追記（利用者、2026-11-19 第 2 回）:** Copilot でも、Work IQ の取得を設定・検証済みなら作成ダイアログの選択は既定でオン（Foundry と同じ。Project ごとに前回の選択を引き継ぎ、外せば Work IQ なしで作成できる）。選択の文言で回答と引用が GitHub Copilot に送られることを示す。根拠: 同じ Project・同じモデル（claude-sonnet-5.5）で、Work IQ なしの作成は分析の準備 8 項目中 1、Work IQ CLI ありは 8 項目中 8（KPI 4 件すべてが Work IQ の出典付き。§15）。取得は Foundry と同じく中継が固定の質問で行い、回答と引用は `internal`・`origin: m365` の出典として GitHub Copilot（`api.githubcopilot.com`）に送る。Copilot のエージェントに Work IQ の MCP/プラグインを道具として渡す方式は、実測（docs/workiq-agentic-retrieval-study.md §14）で 20 KB を超える `retrieve` の結果が一時ファイルに逃がされて読めない・`ask` は許可が必要・回答に引用が残らない・実行ごとに挙動が変わるため採らない。あわせて、BAS の Copilot セッションでは利用者の MCP サーバー・プラグイン（Work IQ を含む）を名前で無効にし、Work IQ は中継経由だけで届く。中継は他の接続先を `providerNotAllowed` で拒否する | 利用者（依頼「WorkIQを利用できるように実装をしてください」「Microsoft FoundryをLLMのプロバイダーとして選択した場合のみ有効」「直接なんらかのWorkIQのAPIやAgentを呼び出してもOK」「この制限は変えられません。他にBusiness Analytics Studioから、WorkIQを使う方法を調査して、実装をしてください」「GitHub CopilotでもWorkIQのプラグインを設定していたら、WorkIQへ問い合わせができるかを調査してください。もし、そうだとしたらGitHub Copilotも利用できると思います」） | `packBuild` の送信データに Work IQ の回答（internal、D-2 の範囲）が加わる。Work IQ の費用（Copilot Credits または Microsoft 365 Copilot のライセンス）はアプリの予算に含まれない。CLI 方式では CLI 自身の外部接続を `BAS_RELAY_OUTBOUND_HOSTS` で強制できない。CLI の `research`（`scripts/lib/research.ts`）の WorkIQ は従来どおり BLOCKED。§3.1・FR-311 への反映は未完了 | `server/workiq.ts`、`server/workiqCli.ts`、`server/relay.ts`（`/relay/workiq*`）、`server/vault.ts`（`workiqRefreshToken`・`workiqCliKey`）、`src/ai/policy.ts` の `WORKIQ_SOURCE`、`packGenerate.ts`、`PackGenerateDialog.tsx`、`AiConnectionForm.tsx` の `WorkIqSettings` |
| D-15 | **利用者の決定（2026-11-12）。** Projectパックの作成は、時間が多少伸びても、利用者の 1 回の操作で分析に必要なデータがそろって終わることを優先する。計測（[docs/workiq-agentic-retrieval-study.md](workiq-agentic-retrieval-study.md) §9）に基づき、`packBuild` の出力上限を 16,000 → 32,000 トークン（段階の回答が 15,525 トークンまで使っていた）、1 回の送信のタイムアウトを 300 → 600 秒、1 回の作成の送信回数の上限を 14 → 15（失敗または JSON のない回答の再送 2 回を含む）、Work IQ の追加取得の質問を 1 回 4 → 8 件、追加取得の資料を 36,000 → 48,000 文字、Work IQ CLI の項目ごとの資料を 6,000 → 9,000 文字、Work IQ の一時的なエラーの再試行を 1 → 2 回にする。どの送信も中継の文字数（200,000）とアプリの推定トークン（100,000）の上限に収まるよう、資料の本文を必要なときだけ比例して短くする | 利用者（依頼「Projectパックの作成の時間が多少伸びてもいいので、必要な情報を1度の私のアクションで、完了させることを優先します。クエリの回数やタイムアウトの待ち時間などを増やしてもいいです」） | 1 回の作成の最大費用の表示が増える（出力上限の 2 倍・送信 1 回分）。入力上限 100,000 トークン・1 日 64 回・月の予算（D-3）は変えない。1 日の残り回数がこの作成の最大回数に足りないときは作成画面に警告を出す。§3.1・PARAM-147〜149 への反映は未完了 | `src/ai/policy.ts`（`PER_USE_LIMITS.packBuild`・`PACK_BUILD_MAX_CALLS`・`PACK_BUILD_TIMEOUT_MS`・`PACK_BUILD_MAX_PROMPT_CHARS`・`WORKIQ_ITEM_MAX_CHARS`）、`packGenerate.ts`、`server/workiq.ts`（`MAX_WORKIQ_TOPICS`）、`server/workiqCli.ts`、`PackGenerateDialog.tsx` |
| D-16 | **選択肢 E を実装（2026-11-12、利用者の実装依頼に基づく）。** 分析に必要なデータの「案件・成果物・取り組み」は、社内の資料に金額・進捗がない（Work IQ の実測 55 件で金額 20%・進捗 0%）ため、案件・成果物・施策のエンティティでは埋まらない。OKR（`OkrExtension`）と同じ形の任意の拡張 `extensions.engagements`（名前・種類・期間・顧客・状態・担当・回数・結果を原文どおりの文字列で持ち、数値を必須にしない。各項目に出典）を加え、充足はこの一覧と案件・成果物・施策の合計で数える。金額・進捗まで資料にあるものは従来どおりエンティティにする。比べた選択肢: 何もしない・数え方だけ変える・数値を任意にする・施策だけ緩める・新しいエンティティ種別・資料の添付。詳細と論理は [engagements-readiness-decision.md](engagements-readiness-decision.md) | 利用者の選択一任と、その後の実装依頼 | 過去の標本では 89% を数値を作らずに表せる見込み。既存の数値の必須条件と計算は変えない。合成データの日英生成テストで 8/8 を検証。実サービスでの再計測は未実施（同文書 §11）。要求・受入条件は [要求定義書 §3.11](requirements-definition.md#311-Projectパックの実施記録) に反映済み | `src/data/extensionSchemas.ts`、`src/data/verify.ts`、`packGenerate.ts`（生成規則・部分修正・項目ごとの除外）、`analysisReadiness.ts`、`EngagementsPanel.tsx`（社外表示では非表示）、`docs/pack.schema.json`、日英の取り込み用プロンプト |
| D-17 | **利用者の決定（2026-11-12）。** [企業と Project の整合調査](company-project-alignment-study.md) の U-1〜U-7 を採用し、企業アンカーと整合案の C-03 用途追加を許可。既存の `packBuild` と同じ設定済み Foundry／Copilot SDK を使い、整合案は別行・別確認とする。Project の公開ニュース検索は既存の Google News RSS を使い、利用者が公開可能と確認した検索語だけを追加する | 利用者（「推奨案を採用」「C-03を許可」「全ての機能を実装」） | 企業データは版付きで共有、Project パックには写しを保存。Work IQ にアンカーを送らず、企業・部門の目標は人が出典付きで入力。負の対照 90% は評価目標であり、合成試験だけで実運用の精度を確定しない | `src/data/companyAnchor.ts`、`src/state/companyAnchors.ts`、`src/modules/project/companyAlignment.ts`、`src/ai/policy.ts` |
| D-18 | **利用者の決定（2026-11-12）。** Projectパックの作成中、検査済みパックと資料を使って SWOT・ファイブフォース・バリューチェーン・3C・バランスト・スコアカードの全手法を生成AIで分析し、Project 別の分析データとして保存する。分析画面を開く操作は保存済み結果の閲覧だけとし、分析を再実行しない。追加送信は回数・費用見積もり・同意・進捗・利用記録に含める | 利用者（依頼「[Projectパック]を作成するプロセスで、`分析`画面にある全ての項目について分析を実行するステップを追加してください。画面を開いたら、分析を始めるのではなく、分析結果を閲覧できるようにしてください。」および分析方法の選択「ai」） | `packBuild` の許可範囲内で検査済みパックと取得資料を再送。人が確認できる画面で結果を開き、既存の分析編集・再計算は維持 | `src/modules/project/packGenerate.ts`、`PackGenerateDialog.tsx`、`AnalysisScreen.tsx`、`src/ai/policy.ts`、`tests/pack-generate.test.ts`、`e2e/ai.spec.ts` |
| D-19 | **利用者の決定（2026-11-12）。** 外部調査を承認する。ただしこの承認は公開 Web の公式サイト調査に限定する。利用者が明示入力した HTTPS URL を入口とし、その公開サイト内の HTML ページだけを最大 6 ページ読み取り、URL・取得日時・本文をローカルの調査キャッシュへ記録する。顧客名や社内情報を検索語として送らず、検索エンジン・Work IQ・生成 AI による追加調査やロゴ画像の自動取得は許可しない。サイトの利用条件と知財の許諾は利用者が確認する | 利用者（明示回答「外部調査を承認します。」） | `--official-url` が指定された場合だけ実際に取得する。生成 AI の `brandResearch` 用途は C-03 未承認のまま。ロゴ画像は別途利用者の許諾チェックと手動選択／パック内画像が必要 | `scripts/lib/research.ts`、`scripts/bas.ts`、`server/site.ts`、`docs/integration-catalog.md`、`tests/ops-pipeline.test.ts`、`tests/pack-generate.test.ts` |
| D-20 | **利用者の決定（2026-11-12）。** 議論画面の「AI に提案を依頼」（FR-050・`recommend`）を、設定済みの接続先（Microsoft Foundry、または GitHub Copilot SDK）で許可する。送るのはテーマ名、テーマに関係する項目（internal を含む、D-2。人物は FR-219 の確認後）、テーマの添付ファイル（テキストは依頼の文に入れ、32,000 文字に収まるよう短くする。画像・PDF は選んだモデルが読める形式だけをファイルとして送る）。他のテーマ・記録・アプリ内のデータは送らない。送信ごとに、項目数・社外秘と人物の件数・送る添付と送らない添付・概算費用を確認してから送る。上限は 1 日 30 回、5 秒間隔、入力 48,000 トークン（推定）、出力 4,000 トークン（出力には推論分が含まれ、短い 5 行の提案で 1,494 トークンを実測したため）、90 秒、D-3 の共通予算。応答は「AI 提案」として記録し、決定にするのは利用者の操作だけ（FR-050） | 利用者（明示回答「`**要判断**`: 承認します。」） | C-03 の許可行が 5 行になる（`recommend`・`explain`・`connectionTest`・`packBuild`・`alignmentProposal`）。Foundry の実請求は不明で予算で制限されない | `src/ai/policy.ts` の `C03_TABLE.recommend`・`PER_USE_LIMITS.recommend`、`src/modules/project/mocks.ts`（`suggestionRequest`・`parseSuggestions`）、`DiscussionScreen.tsx`、`src/modules/ai/AiCommon.tsx`（添付の確認）、`server/relay.ts`（専用の指示文・文字数） |
| D-21 | **本会話の依頼に基づく実装判断（2026-11-13）。** 経営・KPI/OKR・Project の結び付け、貢献のシミュレーション、解決策の種類ごとの成果物（FR-312〜FR-316）は、端末内の決定的な計算（種付きの乱数のモンテカルロ・鎖のデータからの文書の組み立て）だけで実装する。Azure の資源と GitHub Copilot SDK は利用が許可されたが、数値と結び付けを生成 AI に作らせると「値を作らない・数値に出典」の規則と C-03 の用途別の承認に反し、再現性も失うため使わない。新しい C-03 用途・外部送信・費用は発生しない（Azure の予算 10,000 円/月は未使用）。KPI/OKR の定義の取得は既存のProjectパック作成（`packBuild`・Work IQ）の指示に加えるだけで、送信先・回数は変えない | 本会話の利用者（依頼「Microsoft Azureのリソースを使用してよいです。GitHub Copilot SDKも使用してよいです」） | 定義案・成果物の文は人が仕上げる（【要記入】）。生成 AI による下書きは、別途 C-03 の用途の承認を得てから追加できる | `src/modules/project/strategy.ts`・`simulate.ts`・`solutionDocs.ts`・`StrategyPanels.tsx`、`src/data/kpiDefinition.ts`、[strategy-linkage-study.md](strategy-linkage-study.md) |
| D-22 | **本会話の依頼に基づく判断（2026-11-15）。** 段のダッシュボードのエグゼクティブサマリー（FR-319・`stepBrief`）を、設定済みの接続先（Microsoft Foundry、または GitHub Copilot SDK）で許可する。送るのは段の名前、その段のファクト台帳、ファクトが参照する項目（社外向けの表示では非表示の項目を除く。人物は送らない）、ルールベースのサマリーの文だけ。送信ごとに項目数・社外秘の件数・概算費用を確認してから送る。上限は 1 日 30 回、5 秒間隔、入力 16,000・出力 4,000 トークン、D-3 の共通予算。数値とグラフは決定的な計算のまま（D-21）で、AI は文だけを書き、その数値をファクト台帳と照合して台帳にない数値を「未確認」と示す | 本会話の利用者（依頼「［Copilotで生成］ボタンをつけていいです」） | C-03 の許可行が 6 行になる。取り消すときは `C03_TABLE.stepBrief` を未確定に戻せば、ボタンはルールベースの文を「モック」と表示するだけになる | `src/ai/policy.ts` の `C03_TABLE.stepBrief`・`PER_USE_LIMITS.stepBrief`、`src/modules/project/stepBrief.ts`・`StepBriefPanel.tsx`、`server/relay.ts`（専用の指示文） |
| D-23 | **本会話の依頼に基づく判断（2026-11-15）。** 成果物とタスクの提案 `deliverableDraft` に限り、設定済みの Foundry または GitHub Copilot SDK を使用する。送信内容・接続先・費用・自由文中の人物情報とデータ所有者の許可を毎回確認する。社外向けでは非公開項目とプロジェクト自由文を除く。出力はドラフトとして保存し、個別の承認まで確定しない。送信拒否・接続失敗・不完全応答をモックで代用しない。上限は 1 日 30 回、5 秒間隔、入力 16,000・出力 8,000 トークン、D-3 の共通予算 | 利用者（「モックではなく、実装をしてください。AzureやGitHub Copilotの予算を使うことを許可します。」） | 他用途は承認しない。Foundry の実請求は不明でアプリ予算により制限されない | `src/ai/policy.ts`、`src/modules/project/deliverableDraft.ts`、`src/modules/project/deliverablesUi.tsx` |
| D-24 | **利用者の依頼（2026-11-16）。** 旧概要を戦略概要へ置換し、全5段で目標→任意のKPI/OKR→課題→解決策の関係図・状況別の評価軸・次のタスクを示す。`strategyOverview` のAI送信を設定済みのFoundry／Copilot SDKで許可し、本文・関連付け・理由付き優先度・分析をドラフト化して人の確定後に反映する。元データ・作業先・表示対象・言語の変更時は再生成を要求する（D-67 で、書き換える項目・リンク・言語の競合がある場合に限定） | 利用者（「Copilotで最適化」「ドラフト」「確定」およびAzure・Copilot各10,000円/月の許可） | D-21の決定的計算・実績数値非生成は維持。新規Azure資源は作らない。既知の利用料のみプロバイダー別10,000円/月または低いアプリ予算で確認し、不明料金・他アプリやAzure資源の請求を保証しない | `overviewModel.ts`・`StrategyOverview.tsx`・`packEdits.ts` のバッチ確定、`ai/policy.ts`・`ai/client.ts`・`server/relay.ts`。§3.12とC-03へ反映 |
| D-25 | **利用者の依頼（2026-11-16）。** 生成AIへの送信前に毎回表示していた確認画面を廃止し、AI設定で一度だけ、データと添付を送る権限を確認する。同意は端末に保存し、いつでも取り消せる。未同意・取消時は実送信を許可しない。提供者・接続先・モデルの変更時は同意を無効にする。 | 利用者（「Copilotなどにメッセージを送る際の、添付の警告画面は削除」「AIの設定時に、この承諾を1度で」） | 毎回の確認をなくす。個別用途審査は当時の C-03 に基づき残していたが、データ範囲と同意の解釈は D-26 で拡張。料金・提供者の説明は AI 設定で確認する | `settingsStore.ts`・`AiSettingsPanel.tsx`（AI 設定は設定の「AI 設定」タブ（`SettingsTabs`。左側に「一般」「AI 設定」のタブ）の 1 か所だけ。`/settings` 画面と `SettingsDialog` は同じタブを表示する。左のメニューは「設定」から「AI 設定」タブを開く。独立した「AI 設定」メニュー項目は表示しない。起動画面（上部の「設定」ボタン）・Project 管理・作成ダイアログ・各画面のリンクはすべてこの設定を開き、`/ai-settings` 画面は廃止して旧ブックマークはダイアログを開く。2026-11-16 利用者「AI設定が2つの画面から出来ることに大きな問題があります。どちらか一つにしてください」による）・`AiCommon.tsx`・`ai/client.ts`・`ai/policy.ts`、C-03 の条件、AI 送信 E2E |
| D-26 | **利用者の依頼（2026-11-16）。** AI 設定で一度同意した後は、AI 機能ごとの送信ルール・個別確認を設けず、各 AI リクエストに含めるデータの送信を一括で許可する。設定画面の同意文で、自由文や添付を含むリクエスト内容が選択した提供者へ送信されることを明示し、同意をいつでも取り消せるようにする。これは無関係な端末内データや接続資格情報をまとめて送る許可ではなく、技術上の用途別上限・予算・最小化・出力検証は維持する | 利用者（「最初に機微な情報などを送信することに同意しているという点で、全てのデータを送信することに合意したとみなします」） | C-03 の個別用途送信許可・送信確認は終了。接続設定、全体同意、実接続スイッチ、予算と技術上限のゲートは維持。要求ごとのデータ選択・社外向け除外・結果ドラフトの人による確定は維持 | `src/ai/gate.ts`・`src/ai/client.ts`・`src/ai/policy.ts`・`server/relay.ts`・`AiSettingsPanel.tsx`・AI 関連テスト |
| D-27 | **本会話の依頼に基づく実装判断（2026-11-17）。** Microsoft 365 Copilot の業務分析レポート（Markdown）の取り込み（FR-321）は、生成 AI に送らず端末内の決定的な読み取りで行う。レポートは社内（internal）・AI 作成の 1 件の出典とし、文は改変せず全段落を保持する。各段の判断支援の既定値はレポートの優先度・根拠ラベルからだけ付けて「レポート」と表示し、ないものは中立の 3 を「未評価」と表示する（値を作らない）。利用者の評価は Project ごとに端末に保存し、成果物の完了判定（ToDo）には使わない。レポートだけから作る要求定義書の草案も決定的に作り（記述のない箇所と関連は【要記入】）、解決策の鎖から作る FR-315 の成果物とその ToDo（`dlv-docs`）とは別に、保存できる草案として示す。取り込み時の推定（FR-322）も生成 AI を使わず、語の一致度・SMAA・試行のシミュレーション・種類の手掛かり語から決定的に推奨を作る。推奨には理由と見直す条件を付け、利用者が選ぶまで【推定】と示す。事実（基準値・根本原因・未決事項の答え）は推定しない | 利用者（「設定された範囲でAI機能を使用して良いです」）。AI を使わなくても読み取れる構造で、送信すると社内の文書を外へ出すことになるため、送信は既存の用途（`stepBrief` など、D-22・D-26）の範囲に留める | 新しい AI の用途・送信はない。社外向けの表示ではレポート由来の判断支援を出さない | `src/data/reportImport.ts`・`packImport.ts`・`extensionSchemas.ts`・`verify.ts`、`src/modules/project/decisionSupport.ts`・`DecisionSupport.tsx`・`reportRequirements.ts`・`reportDrafts.ts`・`stores.ts`（`proj.decision`） |
| D-28 | **本会話の依頼に基づく判断（2026-11-18、2026-11-19 補足）。** KPI/OKR のドラフト作成（FR-325・`kpiOkrDraft`）を、設定済みの Microsoft Foundry または GitHub Copilot SDK で許可する。候補の採用は Project の目的、既存の KPI/OKR、未採用の社内候補（合計 30,000 文字まで）を送り、ID・目標の文・理由だけを書かせ、数値は記載から決定的に入れる。不足分の作成は会社情報とパックの課題・原因・KPI の要約（最大 30 項目、各名前 120・説明 240 文字）も送り、根拠 ID と KPI 参照を検証する。新しい指標の数値・期限は空欄、出どころは保存・再編集後も「定義案」。パック・Project・保留中ドラフトにない種類だけを明示操作で提案し、既存項目を変えない。上限は 1 日 30 回、5 秒間隔、入力 16,000・出力 4,000 トークン、D-3 の共通予算。D-25 の設定時同意を使い、送信内容と概算費用を示す | 本会話の利用者（2026-11-18 のドラフト作成・編集・保存の依頼、2026-11-19 の「Projectパックの作成後に、KPI/OKRが無い場合に、ドラフトのKPI/OKRを作成する機能」の依頼） | 新しい AI 用途・接続・設定画面は増やさない。実接続・同意・予算の既存ゲートを使う。未取得は未定義と断定しない。人物エンティティ・添付・パック全体は送らない | `src/ai/policy.ts`、`src/modules/project/kpiAdopt.ts`・`KpiAdoptUi.tsx`・`stores.ts`（`proj.kpiDrafts`）、`server/relay.ts`。検証: `tests/kpi-adopt.test.ts`・`e2e/kpi-adopt.spec.ts` |
| D-29 | **本会話の依頼に基づく実装判断（2026-11-18）。** ［リソースの最適化］（FR-326）は、業種を決定的な辞書で分類し（AI に推定させない）、業種共通の最小費用流（人→仕事、拠点→地域）で厳密に解く。説明文は計算した事実から作り、出どころ（パック・算出・仮定・シミュレーション）の印を付ける。AI の説明は新しい用途を作らず既存の `explain`（Microsoft Foundry）で、画面に出した事実の文だけを送り、人物名は「担当者n」に置き換える（FR-219 の確認を経ないため）。接続がなければ事実をそのまま示す | 利用者の依頼「AIを使用してよいです」に対する実装判断 | 説明が AI の誤りに左右されない。最適解は既存の輸送問題の解・総当たりと一致することをテストで示す | `src/domain/resourceIndustry.ts`、`src/domain/resourceModel.ts`、`src/modules/resource/`、`tests/resource.test.ts`、`e2e/resource.spec.ts` |
| D-30 | **本会話の依頼に基づく実装判断（2026-11-18）。** FR-325 の［Copilotでドラフト作成］を、アプリと同じプロンプト・リレーの処理・実データで実モデル（Foundry・Copilot SDK）に送って測り（`scripts/kpi-draft-bench.ts`）、見つかった欠陥を AI に頼らず決定的に直す。(1) Azure のコンテンツ フィルターの拒否は旧形式で再試行せず `contentFiltered` として示す（再試行が `unsupported_parameter` で理由を隠していた）。(2) `kpiId` のない主要な結果は数値と語で社内 KPI に照合し（PARAM-174）、同じ指標のドラフトを重ねない。照合は誤ってつなぐより、つながずにドラフトを残す方を選ぶ。(3) プロンプトに既存 KPI の目標を含め、同じ指標を再び選ばせない | 利用者の依頼「実際のモデルでの品質は未確認: 調査をしてください」に対する実装判断 | FR-325 に AC-919・AC-920、PARAM-174 を追加。業務上の適切さは担当チームの判定に残す | 品質は自己申告でなく、Azure のエラーコード・保存した生の応答・規則による指標（候補 ID・上限・数値・重複・安定性）で判断。`server/relay.ts`、`src/modules/project/kpiAdopt.ts`、`tests/kpi-adopt.test.ts`、`tests/ai-relay.test.ts` |
| D-31 | **本会話の依頼に基づく判断（2026-11-19）。** Azure AI Speech・Azure AI Vision を Microsoft Foundry の MAI モデルの最新版に置き換えない。依頼の条件「MAI の方が性能が良い場合」を満たす根拠がないため。**音声合成（FR-080）:** 最新の MAI-Voice-2.1／MAI-Voice-2.1-Flash はプレビュー（SLA なし）で、別のサービスではなく Azure Speech の同じ API の「声の名前」として使う。対応 23 言語に日本語がなく、Japan East の Foundry リソースの音声一覧（2026-11-19 に実測）でも、MAI の声 289 件・26 ロケールのうち `ja-JP` は 0 件だった（Learn の言語表にある旧版の `ja-JP-Haruto:MAI-Voice-2-Flash` もこのリソースにはない）。日本語が主の本アプリで置き換えると、日本語の読み上げができなくなる。公開されている比較は英語だけで、聴取試験ではなく文字起こしからの推定。**手書き認識（FR-090）:** MAI には文字認識のモデルがない（MAI-Image は画像の生成・編集、MAI-Thinking-1 は文字の入力だけ）。音声認識の MAI-Transcribe-2 は、本アプリに音声認識の機能がないため対象外 | 利用者の条件付き依頼（「Azure AI SpeechやAzure AI Visionよりも、Microsoft Foundryで使えるMAI-xxの最新版の方が、性能が良い場合は…置き換えてください」）に対する判断 | FR-080・FR-090・FR-182・FR-328、設定画面、中継、接続確認は変えない。**見直す条件:** (1) 接続確認で使う音声一覧に `ja-JP` の最新の MAI-Voice が現れ、一般提供になる。(2) 日本語・英語の同じ台本で、現行の Neural／HD の声と盲検で聴き比べ（MOS／CMOS）、MAI が優ると示される。(3) Foundry に文字認識・手書き認識の MAI モデルが出る。音声合成は API が同じなので、条件を満たせば声の名前の変更で切り替えられる | 変更なし（文書だけ）。根拠: Microsoft Learn「MAI-Voice in Azure Speech」「MAI-Transcribe in Azure Speech」「Foundry Models sold by Azure」「Language and voice support for Azure Speech」と、`GET https://<名前>.cognitiveservices.azure.com/tts/cognitiveservices/voices/list`（中継の接続確認と同じ無料の要求） |
| D-35 | **本会話の依頼に基づく判断（2026-11-18）。** 事業効果のドラフト作成（FR-335・`valueDraft`）を、設定済みの接続先（Microsoft Foundry、または GitHub Copilot SDK）で許可し、AI が金額を含む下書きを作ることを認める。条件: (1) 金額には計算式と入力を必ず付けさせ、アプリが eval を使わずに再計算して最頻値と照合し、パックの値を名乗る入力は値と照合する（PARAM-188）。(2) 検算できない金額は「検算できない」と示して一括採用しない。(3) 下書きは人が採用するまで保存データを変えず、採用後も出どころ（計算式・入力・照合結果）を残す。(4) 資本コストは出典の本文に % で書かれているときだけ根拠ありとする。AI を使わない［ルールで下書き］を併せて置き、接続がなくても同じ検証で解決できるようにする。上限は 1 日 30 回・5 秒間隔・入力 16,000・出力 8,000 トークン、D-3 の共通予算、D-25 の設定時同意 | 本会話の利用者（依頼「［Copilotで最適化］や［Copilotでドラフト作成］などアプリケーションの中でAIを使ってでも、可能な限り各課題の項目をアプリケーション自身が解決をできるようにしてください」） | D-21 の「貢献の数値を生成 AI で作らない」を FR-335 の効果の下書きについて緩める（KPI への貢献の数値は従来どおり人が入れる）。C-03 に `valueDraft` の許可行が増える。取り消すときは `AI_USES` から `valueDraft` を外せば、ボタンは理由を示して送信せず、ルールの下書きは残る | `src/ai/policy.ts`（`valueDraft`・`PER_USE_LIMITS.valueDraft`）、`server/relay.ts`（`VALUE_DRAFT_SYSTEM_PROMPT`、JSON 応答）、`src/modules/project/valueModel.ts`（`valueDraftPrompt`・`parseValueDraft`・`evalFormula`・`ruleDraft`・採用）、`ValueResolve.tsx`、`tests/value-model.test.ts`、`e2e/project-value.spec.ts` |
| D-36 | **本会話の依頼に基づく判断（2026-11-18）。** 事業効果の数値の説明（FR-336・`valueExplain`）を、設定済みの接続先（Microsoft Foundry、または GitHub Copilot SDK）で許可する。AI は説明文だけを書き、図はアプリが計算と同じ中間の値から描く。AI に送るのはアプリが計算したファクト台帳・名前・ルールの説明だけで、文中の数値は台帳と照合し、ないものを「台帳にない数値」と示す。接続がないときは同じ台帳から端末内で作った説明をモックとして示す（FR-011）。上限は 1 日 30 回・5 秒間隔・入力 16,000・出力 4,000 トークン、D-3 の共通予算、D-25 の設定時同意 | 本会話の利用者（依頼「数値の根拠のメカニズムを経営者やビジネス面での意思決定者が理解しやすい説明とVisualや図を動的に作成する機能を追加…［Copilotで説明］ボタンを押した後に、それを表示」） | C-03 に `valueExplain` の許可行が増える。取り消すときは `AI_USES` から外せば、ボタンは端末内の説明だけを示す | `src/ai/policy.ts`（`valueExplain`）、`server/relay.ts`（`VALUE_EXPLAIN_SYSTEM_PROMPT`、JSON 応答）、`src/modules/project/valueExplain.ts`（文献・台帳・計算の例・木・ルールの説明・照合）、`ValueExplain.tsx`、`valueEngine.ts`（`linePv`） |
| D-37 | **本会話の依頼に基づく判断（2026-11-19）。** Microsoft Foundry の `Microsoft-Decision-1.1`（決定モデル。質問ごとに yes の確率〈`noul`〉・選択・順位などの構造化された答えだけを返す）を、FR-325 の［Copilotでドラフト作成］の前段の絞り込み（`kpiOkrScreen`）に使う。社内の KPI/OKR の候補ごとに「Project の目的を測るか」（PARAM-189 以上で残す）と「既存の KPI/OKR と同じ指標か」（PARAM-190 以上で外す）を 1 回の要求でまとめて問い、残った候補だけを `kpiOkrDraft` に送る。文の作成・候補の選択・数値の読み取りは従来どおり。候補 ID は送らず `c1`… の不透明な鍵にする（最大 32 件。超える分・答えがない候補は絞り込まない）。決定モデルが使えない・失敗したときは理由を示して絞り込まずに従来の流れへ戻り、すべて外れたときは chat を呼ばない。接続は chat と別のリソース・API キー（中継の保管庫 `decisionKey`、端末へは返さない）で、AI 設定のダイアログの 1 つの区画から合成データの試験に成功したときだけ保存し、キーを変えると署名が無効になり再試験まで使わない。実接続・送信の同意・D-3 の共通予算を共有し、上限は PARAM-191 | 本会話の利用者（依頼「AI機能が必要なPRDの中で、Microsoft Foundryの`Decision モデル`を使った方が効果的なケースをリストアップして、もし1つでもあるようなら、`Decision モデル`をデプロイをして、それを使うように変更」）。候補: FR-325 の候補の選別（採用）、D-17 の整合提案の分類・FR-186／D-24 の戦略の軸と優先度（閉じた判断を文の中で行う箇所。今回は対象外） | chat に「どれを選ぶか」と「どう書くか」を同時にさせると、無関係・重複の候補を選ぶ欠陥（D-30）が文の質と混ざって検証しにくい。閉じた判断を確率で返すモデルに分け、閾値と除外理由を画面に示して人が確かめられる。費用は 1 回の絞り込みで約 1,400 トークン（Azure の単価 6.64566 円／100 万トークン〈Global, 2026-11-01〉で約 0.01 円）。実リソースは `rg-bas-decision`／`bas-decision-vrcfb`、デプロイ `decision-1-1`（GlobalStandard・容量 50）。**見直す条件:** 実データで絞り込みが妥当な候補を外す（偽陰性）ことが分かったときは PARAM-189 を下げる。D-17・FR-186 へ広げるときは同じ接続を使い、用途を `DECISION_USES` に足す | `src/ai/decision.ts`（定数・検証・単価）、`server/relay.ts`（`/relay/decision`・`/relay/decision/screen`、`decision.json` の HMAC 署名）、`src/modules/ai/decisionClient.ts`・`DecisionSettings.tsx`・`AiSettingsPanel.tsx`・`settingsStore.ts`（`isDecisionReady`）、`src/modules/project/kpiAdopt.ts`（`kpiScreenRequest`・`applyKpiScreen`）・`KpiAdoptUi.tsx`。検証: `tests/ai-relay.test.ts`・`tests/kpi-adopt.test.ts`・`e2e/ai.spec.ts`・`e2e/kpi-adopt.spec.ts`、実デプロイでの中継経由の呼び出し（2026-11-19） |
| D-38 | **利用者の決定（2026-11-24）。** 生成AIの予算管理を廃止する。月の予算（警告 80%・停止 100%）、単価と円の費用の推定・記録、ストーリー動画のサーバー料金設定・予約・月の割当、月の合計・予算の水準の表示、利用記録の 13 か月の保持と削除の操作を削除した。代わりに、各ジョブ（Projectパックの作成、一括生成、段の要約など）の画面に、そのジョブだけの入力・出力・合計トークンを、プロバイダー（Microsoft Foundry、GitHub Copilot）が報告した値で表示する。報告がないときは「不明」、取り消し・タイムアウトなどでアプリが見積もったときは「推定」と明記し、混ぜない。安全のための上限（1 回の入力・出力トークン、最小の送信間隔、用途ごとの 1 日の回数）は維持する。利用記録（`bas.ai.ledger`）は 1 回ごとのトークンの記録として残し、旧記録の費用の項目は無視して読み込む | 利用者 | D-3 と、D-7 の保持期間・削除の操作、D-12・D-13・D-23 などの「予算の範囲」、PARAM-117〜120・128〜131、FR-276・NFR-COST-001 の予算の部分を置き換える。料金は Azure と GitHub で確認する | `src/ai/budget.ts`（回数・間隔・サイズの確認のみ）、`src/ai/tokenUsage.ts`、`src/modules/ai/AiCommon.tsx`、各ジョブの画面、`server/relay.ts` |
| D-39 | **本会話の依頼に基づく判断（2026-11-26）。** 現在の 5 つの分析に足す優先順位の分析として、課題の順位の確かさ（SMAA の順位の受容性）と次に確かめる 1 つ（EVPPI）を採用する（FR-364）。今のデータ（影響度・実現性・出典と KPI の有無）だけで計算でき、AI もウェブも使わず、同じデータなら同じ結果になる。評価の誤差（PARAM-192）は暫定 | 本会話の利用者（依頼「できたら1つその中でやることを決めたい」）。候補: Cost of Delay／WSJF、イノベーションの野心マトリクス、ジョブ理論の機会スコア、狩野モデル、AHP、プロセスマイニング、PESTEL ほか（[調査](prioritization-method-study.md) §2） | 他の候補は効果・期間・顧客調査・一対比較・イベントログが要り、今のパックでは計算できないか既存の 5 つと重なる。点推定の順位に「どの程度確かか」と「次に何を確かめるか」を足すのが、1 つを決める支援として最も直接的。**見直す条件:** 施策の年間効果と期間がそろったら Cost of Delay／WSJF を比べる。評価者が複数になったら PARAM-192 を評価のばらつきの実測で置き換える | `src/modules/project/priorityRobustness.ts`、`priorityAnalysis.ts`（`robustness`・`analyzePackPriority`）、`PriorityRobustness.tsx`、`PackGenerateDialog.tsx`・`PackDataScreen.tsx`（要約）。検証: `tests/priority-robustness.test.ts`（閉じた式との一致）、`e2e/project-step-dashboard.spec.ts` |
| D-40 | **本会話の依頼に基づく判断（2026-11-26）。** 「候補の比較」をデータを取得した場合で再分析し、遅延コスト（CD3）を追加する（FR-365）。課題ごとの月あたりの価値と残り期間は、解決策の年間効果・施策・資料の数字・人の見積もりから取得・保存でき、取得すると 1 位が変わり得る。手法ごとの準備状況を取り込みのたびに示す。値の幅（PARAM-195・PARAM-196）は暫定 | 本会話の利用者（依頼「データを取得したら比較結果が変わるかを調査」）。候補: ODI、狩野モデル、AHP、プロセスマイニング（[調査 §8](prioritization-method-study.md)） | 実機のパック 3 件は課題 1 件・金額 0 件で、どの手法も比べられなかった。CD3 は今のアプリの経路でデータを取得でき、サンプルで影響度×実現性と 1 位が入れ替わる（差 約 1,650 万円）。ODI・狩野は顧客調査、プロセスマイニングはイベントログが要りアプリで取得できない。AHP は基準 2 つで重みのスライダーと同じ。**見直す条件:** 顧客調査やイベントログを取り込めるようになったら ODI・狩野・プロセスマイニングを比べる。並行して進める体制なら CD3 の 1 チームの前提を見直す。実機で作成した課題の件数と金額の有無を数え直す | `src/modules/project/costOfDelay.ts`、`CostOfDelay.tsx`、`priorityAnalysis.ts`（`costOfDelay`・`readiness`）、`deliverables.ts`（`delayEstimates`）、`src/data/extensionSchemas.ts`・`verify.ts`（`delayCost`）、`packGenerate.ts`（作成の規則）。検証: `tests/cost-of-delay.test.ts`、`e2e/project-step-dashboard.spec.ts` |
| D-41 | **利用者の決定（2026-11-25）。** ［全ステップのドラフトを一括作成］をいつでも実行できるようにする。一括作成が使う 3 用途（`deliverableDraft`・`stepBrief`・`strategyOverview`）の制限をすべて削除する: 1 日の回数（各 30 回）、送信間隔（5 秒。中継の `429 tooSoon` を含む）、入力の推定トークン（16,000）、一括作成の開始前の残り回数の検査、送信本文と文脈の文字数（32,000 → `packBuild` と同じ 200,000。中継の要求本文 1 MiB に収まる技術上の値）。要約と戦略最適化の 1 回の時間を 60 秒 → 300 秒（`STEP_DRAFT_TIMEOUT_MS`）にする。D-22・D-23・D-24 の回数・間隔・入力の上限を置き換える | 利用者（依頼「エラーを回避するために、全ての制限を削除してください」「Copilotで全ステップのドラフト作成が、いつでも実行できることが完了条件です」） | 制限ではない保護は残す: AI 設定での送信同意（D-26）、接続設定、社外向けの機密除外、他のウィンドウでの変更の検知、ドラフトを承認まで確定しないこと、出力トークンの指定（8,000・4,000）。プロバイダー側のレート制限・クォータ（Foundry の 429 など）とモデルのコンテキスト長はアプリの外の制約で、削除できない。費用はアプリで制限しない（D-38） | `src/ai/policy.ts`（`PER_USE_LIMITS`・`DRAFT_MAX_PROMPT_CHARS`・`STEP_DRAFT_TIMEOUT_MS`）、`server/relay.ts`（`MAX_AI_CHARS_BY_USE`・`MAX_TIMEOUT_MS_BY_USE`）、`BatchDraftDialog.tsx`、`batchDraft.ts`、`stepBrief.ts`、`StrategyOverview.tsx`、`deliverablesUi.tsx`。検証: `tests/project-batch-draft.test.ts`、`tests/ai-relay.test.ts`（D-41）、`e2e/project-batch-draft.spec.ts`（D-41） |
| D-42 | **本会話の依頼に基づく判断（2026-11-26）。** 事業目標（会社・事業部の表明目標）を Work IQ・Microsoft Foundry・GitHub Copilot で取得し、3 段階で扱う（FR-367）。「根拠が明確」かは AI の自己申告ではなくアプリが決める: 根拠の原文に引用・目標の文・期間がそのまま（空白・記号を除く）あり、文中の数値がすべて根拠にあり、公開資料なら URL がある場合だけ企業アンカーへそのまま登録する（新しい版。原文・場所・URL を出典に残す）。それ以外（言い換え・期間なし・根拠に無い数値）は「根拠が不明瞭」、根拠が無いものは「データが無い」として関連データから作ったドラフト（未保存）にし、人が確認して保存する。社内 OKR は目標の根拠として使うが、OKR を会社の表明目標とは見なさない。`objectiveDraft` は一括作成でも使うため、D-41 と同じく出力（4,000 トークン）以外の上限を設けない | 本会話の利用者（依頼「根拠が明確- そのまま入手データを登録」「根拠が不明瞭 - ドラフトとして、関連データから、データを作成して登録」「データが無い - ドラフトとして、関連データから、データを作成して登録」） | 候補: (a) AI の段階をそのまま信じる → 言い換えや作った数値が「表明目標」として確定し得るので不採用。(b) すべてドラフトにする → 「そのまま登録」の依頼に反する。(c) 原文一致の検査で登録（採用）。誤って登録しても企業アンカーは版で残り、ダイアログで直せる。**見直す条件:** 実機で原文一致が厳しすぎて明確な目標がドラフトに落ちる割合が高い、または Work IQ の引用が原文でなく要約になる場合は、一致の判定（表記ゆれ）を見直す | `src/modules/project/objectiveDraft.ts`（`objectiveEvidence`・`classifyObjectives`・`applyObjectives`・`collectObjectives`・`storeObjectives`）、`StrategyOverview.tsx`、`StrategyObjectiveDialog.tsx`、`batchDraft.ts`、`stores.ts`（`useObjectiveDrafts`）、`server/workiq.ts`（`objectivesCompany`・`objectivesUnit`）、`server/relay.ts`、`src/ai/policy.ts`。検証: `tests/objective-draft.test.ts`、`tests/ai-relay.test.ts`、`e2e/strategy-portal.spec.ts` |
| D-43 | **利用者の決定（2026-11-26）。** (1) KPI か OKR のどちらか 1 つでも顧客の定義があれば根拠の妥当性は高いとし、どちらも無いときは AI のドラフトを「仮置き」として使い、人が後で検査する（FR-368）。(2) Confidential 以上のラベルの Work IQ の情報は、アプリが Microsoft 365 と同じ保護を保てないため、既定では取り込まない。Microsoft 365 では秘密度ラベルのポリシー（暗号化・アクセス権の取り消し）、監査ログ、DLP が効くが、アプリに入った本文はこの PC のデータベース（暗号化なし）とファイルに平文で置かれ、ラベルの取り消しも監査も届かない。そのため設定の［Confidential情報も扱う］（既定はオフ）で利用者が明示して取り込み、保存の責任は利用者が負う（FR-369）。(3) 保持は最初に取り込んだ日から PARAM-198（既定 7 日）。起動時と 10 分ごとに期限を過ぎた顧客の作業データを消し、［今すぐ削除］で全件を消す。範囲は顧客単位の作業データ（企業 ID で結び付け、取得の後に登録された同じ名前の企業も結び付ける。デモを開いて取得したときはデモも）で、登録・名前・目的・関係は残す。オフに戻しても保存済みは消さない（FR-370） | 本会話の利用者（依頼「同じセキュリティレベルが維持できない場合は、[設定]画面で[Confidential情報も扱う]のトグルを設置」「初期設定で7日で削除」「今すぐ削除」） | 候補: (a) アプリ内で暗号化して保持 → 鍵が同じ PC にあり、ラベルの取り消し・監査・DLP は再現できず「同じ保護」にならないので不採用。(b) 項目単位で消す → 本文から作った派生データ（課題・KPI・要約）を追跡できず消し漏れるので、顧客の作業データ全体を消す（採用。過剰に消える側に倒す）。(c) トグル＋保持期間＋今すぐ削除（採用）。データベースは secure_delete と WAL の切り詰めで削除済みの値を残さないが、取り込んだパックのファイルは削除のみで上書きはしない。ラベルの判定は名前の一致と 100 文字で切れたラベルを Confidential 以上とみなす（見逃しより過剰な拒否を選ぶ）。**見直す条件:** 中継がラベルの ID（GUID）を返せるようになった、または OS の資格情報ストアで暗号化した保存先を用意できた場合 | `src/state/confidential.ts`、`src/ai/sensitivity.ts`（`isConfidentialLabel`）、`src/modules/ai/relayClient.ts`（`setWorkIqConfidentialGate`）、`server/workiqCli.ts`（資料ごとの除外 `excludeConfidential`・`withheld`）、`src/state/projects.ts`（`wipeCompanyWorkData`・`wipeScopeWorkData`）、`src/screens/ConfidentialPanel.tsx`、`scripts/lib/device.ts`、`src/modules/project/kpiOkr.ts`（`kpiBasis`・`needsReview`）、`deliverables.ts`。検証: `tests/confidential.test.ts`、`tests/project-deliverables.test.ts`、`e2e/settings-confidential.spec.ts` |
| D-44 | **利用者の決定（2026-11-26）。** ［全ステップのドラフトを一括作成］の失敗（中継の `502 badProviderResponse`）を減らす。原因は推論モデル（`gpt-chat-latest`）が出力トークンの上限 8,000 を見えない推論で使い切り、`finish_reason=length` で本文が空になることだった（診断ログ 8 件すべて `deliverableDraft`）。(1) 出力の上限を引き上げる: `deliverableDraft`・`solutionDraft`・`strategyOverview` は 32,000、`stepBrief`・`objectiveDraft` は 16,000。(2) すべてのモデル呼び出しで推論の深さ `reasoning_effort` を `medium` にする（Foundry。拒否されたら付けずに再送し、さらに旧形式 `max_tokens` で再送。GitHub Copilot はモデルが対応する場合だけ `reasoningEffort`、上限はモデル自身の上限を超えない）。(3) 上限で切れた応答は `502 outputLimit`（課金されたトークン数付き）として返し、利用者に「出力上限」と示す。(4) 22 項目の As-Is は「項目」と「タスク」の 2 回に分けて作成し、他のステップも上限で切れたら 1 回だけ分割して再作成する。要約・解決策・戦略は 1 回だけ再試行する。(5) 一括作成は失敗したジョブを「失敗」にして残りを続け、最後に失敗の一覧を示す（他のウィンドウでの変更と保存の失敗は従来どおり停止）。(6) 失敗した呼び出しでも課金されたトークンを記録に残す（`failed`）。(7) 中継に `stage`（ジョブ ID）を送り、診断ログに `finishReason`・トークン数・本文の長さとともに残す（本文は残さない）。(8) 解決策のドラフトに専用の用途 `solutionDraft` を設ける（JSON モード） | 利用者（依頼「改善案（優先順）を全て実行してください」「上限を引き上げてください。reasoning-effort は medium にしてください」） | 実測: 記録の最大出力トークンは `deliverableDraft` Foundry 7,763（中央値 6,791）、Copilot 12,605、`packBuild` 21,661、`stepBrief` 1,551、`strategyOverview` 3,553、`objectiveDraft` 2,469。8,000 は推論込みでは足りず、最大値の約 2.5 倍を上限にした。実機の確認（2026-11-26、サンプルの As-Is、`medium`・32,000）: 1 回で作成すると出力 10,286 トークン（`reasoning_tokens` 0、`finish_reason=stop`、55 秒、22 項目すべて解析）。推論が無くても本文だけで 8,000 を超えるので、上限の引き上げは推論の深さとは独立に必要。分割すると項目 8,639・タスク 6,832 トークンで、どちらも単独で 8,000 前後に収まる。D-41 のとおり回数・間隔・入力の上限は設けない（出力の上限だけ）。候補: (a) `reasoning_effort: low` → 品質が下がるので利用者の指定 `medium` を採用。(b) 上限だけ引き上げ → 推論が長いと依然切れ得るので、分割・再試行・継続を併用（採用）。「拒否された」記憶はテストの順序依存を避けるため持たず、対応しないデプロイでは最大 2 回の課金されない 400 が増える。**見直す条件:** 診断ログで `outputLimit` が続く、または `reasoning_tokens` が上限の大半を占める場合は上限・分割の基準（`DRAFT_SPLIT_SECTIONS`=16）を見直す | `src/ai/policy.ts`（`AI_REASONING_EFFORT`・`DRAFT_MAX_OUTPUT_TOKENS`・`BRIEF_MAX_OUTPUT_TOKENS`・`solutionDraft`）、`server/relay.ts`（`forward`・`forwardCopilot`・`stage`・`outputLimit`）、`server/copilot.ts`（`sessionLimits`）、`src/ai/client.ts`（`liveErrorCode`・失敗の記録）、`src/modules/project/deliverableDraft.ts`（`draftParts`・`requestDeliverableDraft`）、`batchDraft.ts`、`BatchDraftDialog.tsx`、`solutionDraft.ts`。検証: `tests/ai-relay.test.ts`・`tests/project-batch-draft.test.ts`・`tests/pack-generate.test.ts`（D-44）、`e2e/project-batch-draft.spec.ts`（D-44） |
| D-45 | **利用者の決定（2026-11-25）。** Microsoft Foundry の使用モデルを `gpt-6.2-sol` に変える。(1) デプロイ `gpt-6.2-sol`（モデル `gpt-6.2-sol` 2026-11-17、GlobalStandard、容量 2,000 = サブスクリプションのクォータの上限）を作成し、`gpt-chat-latest` のデプロイを削除した。(2) コンテキストウィンドウは最大にする。モデルの 1,050,000 トークン（入力 922,000・出力 128,000）はモデルの性質でデプロイでは設定できないので、アプリが求める出力の上限を最大の 128,000 トークンにした（`MODEL_MAX_OUTPUT_TOKENS`。一括作成の 5 用途と `packBuild`）。上限は予約ではなく上限値で、課金は実際に出力した分だけ。(3) 接続の既定の選択に `gpt-6.2-sol` を最優先で追加した。(4) アプリの設定（`.bas-local/connection.json`）を `gpt-6.2-sol` に切り替えた（中継が実際の呼び出しで確認して保存） | 利用者（依頼「Microsoft Foundryで使用するモデルは gpt-6.2-sol に変更をしてください。gpt-chat-latest は削除してください。Context Window Size は常に最大にしてください。このアプリケーションは大量の文字が必要なためです」） | 確認（2026-11-25）: `gpt-6.2-sol`（アジア太平洋、GlobalStandard、クォータ 2,000）。`max_completion_tokens` 32,000、`reasoning_effort: medium`、JSON モードを受け付け、最初の応答は `reasoning_tokens` 0。中継経由で `max 128,000`・入力約 6.6 万文字が成功。費用: 入力 US$2.00・出力 US$10.00 / 100 万トークン、入力が 272,000 トークンを超える要求は入力が 2 倍・出力が 1.5 倍。月 1 万円の予算内かは使用量しだいで、1 回の一括作成（約 17 回、1 回あたり 7,000〜10,000 出力トークン）は数十円の見込み。候補: (a) 容量を小さくする → 課金は変わらず、レート制限だけ下がるので不採用。(b) 出力上限を 128,000 に引き上げ（採用）。前のモデルより大きい上限は、他のモデルのデプロイが拒否する場合がある（400 → `reasoning_effort` なし → 旧形式の再送）。**見直す条件:** 別のモデルに切り替える場合は、そのモデルの最大出力に合わせて `MODEL_MAX_OUTPUT_TOKENS` を直す。推論の提供終了（2027-11-17）の前にモデルを見直す | `src/ai/policy.ts`（`MODEL_MAX_OUTPUT_TOKENS`）、`src/modules/ai/EntraConnection.tsx`（`PREFERRED`）、`docs/relay-config.md`（Model used by the app）。検証: `tests/ai-connection-form.test.tsx`、`tests/ai-relay.test.ts`、`e2e/ai.spec.ts` |
| D-46 | **本会話の依頼に基づく判断（2026-11-26）。** Work IQ で社内の KPI/OKR（`extensions.okr`）を取得していても、メイン画面の戦略マップの KPI・OKR の段が「未登録／確認が必要」のままだった。原因は (1) Project の KPI はパックの数値つきの KPI エンティティだけから作られ、文章だけの社内 KPI/OKR は候補のまま残る、(2) マップは保存済みとドラフトだけを表示する、(3) 全ステップの一括作成に KPI/OKR の作業がない、(4) 採用しても「未計測」「FY27」などは空欄になり保存の検証を通らない、の 4 点。対応: `kpiOkrDraft` に「Mode: fill」を加え、候補の選択（または不足分の提案）の後に必ず 1 回、空欄（単位・基準値・現在値・目標・期限）を記載された目標・定義・期間・目的から推定させ、OKR が貢献する事業目標を選ばせる（FR-371）。推定値は欄ごとに「Copilot の推定（要確認）」と根拠を示し、利用者が編集した欄は推定の表示を外す。すでに値のある欄は変えない。ドラフトは保存するまで KPI 表に入れない（マップにはドラフトとして出る）。全ステップの一括作成にも社内向け表示のときだけ KPI/OKR の作業を加える。`kpiOkrDraft` は一括作成の他の用途と同じく出力の上限だけにし（1 日の回数・間隔・入力の上限なし。D-41）、入力 200,000 文字・300 秒まで。1 回に推定する KPI は PARAM-199 まで。推定できなかった欄（「FY27」のように日付にならない期限、数値でない回答、回答にない欄）が残り、直前の回で 1 欄以上埋まったときは、残りの欄だけをもう一度尋ねる（合計 PARAM-200 回まで）。それでも残る欄は、空欄のまま保存できない状態を避けるため、決まった規則で「仮置き（Copilot の推定なし・要確認）」の値を入れる: 名前は定義から、単位は記載された目標から（なければ件）、目標は記載された数値、基準値は現在値（なければ 0）、現在値は基準値、目標がなければ基準値、期限は期間の日付→同じ期間の他のドラフトの期限→1 年後。仮置きの欄は欄ごとに規則を示し、［Copilotで空欄を推定］の対象に残して Copilot の推定で置き換えられる。利用者が入力した値・Copilot の推定は変えない。会計年度の設定がないため「FY27」を規則で日付にはしない。実モデルでの推定の品質は未測定で、重複や矛盾する記載は根拠の文で利用者に示すだけ |
| D-47 | **本会話の依頼に基づく判断（2026-11-26）。** 顧客の PC での実行方法は「ポータブル一式 zip」（FR-373）とする。Docker・WSL・Node のインストール・管理者権限を前提にできない顧客が多く、展開して起動するだけの形が最も手順が少ないため。(1) Node は公式の配布物をハッシュで検証して同梱し、中継は 1 ファイルにまとめる。ネイティブ・大きいモジュール（MSAL、Copilot SDK、undici、zod、fast-xml-parser）は外部のまま、ロックファイルから対象の OS・CPU 用に入れる。(2) データは展開したフォルダーの外のユーザーごとのフォルダーに置き、更新は zip の差し替えで行う。(3) GitHub Copilot のランタイム（約 180 MB）は既定で含め、`--no-copilot` で外せる。(4) ネットワーク（FR-372）は設定より自動検出を優先し、BAS の設定 → 標準の環境変数 → OS の設定 → 直接の順に決める。証明書は OS のストアを信頼し、検証は止めない。NTLM・Kerberos のプロキシ認証は Node で安全に実装する手段がないため対象外とし、IT への許可の依頼かローカルの認証プロキシを案内する。(5) 署名（Windows の Authenticode、macOS の公証）は顧客の配布方針に依存するため未実施。SmartScreen・Gatekeeper・AppLocker で止まる場合の手順は README と報告書に記載する |
| D-48 | **本会話の依頼に基づく判断（2026-11-26）。** 顧客への配布は GitHub Release、案内は GitHub Pages（FR-374）とする。(1) zip は Pages に置かず Release の資産にする（1 ファイル 2 GiB 未満・Pages のサイト 1 GB の上限があり、版の履歴とハッシュを Release に集約できるため）。ダウンロード ページは API で最新の Release を読み、静的な HTML のまま版を更新しなくてよい。(2) zip は手元ではなく GitHub Actions でタグから作り、作成元の証明を付け、第三者が `gh attestation verify` とハッシュで確かめられるようにする。(3) スクリーンショットは手で撮らず、実際の zip を展開・起動して撮るスクリプトで作り、UI の変更に追従して撮り直せるようにする。(4) 手順書は Pages と github.com の両方で読めるよう Markdown にし、見出しの ID は `<a id>` で付ける。(5) 公開（commit・push・Pages の Source を GitHub Actions にする・タグの push）はリポジトリーの所有者が行う。macOS 15 以降は右クリック →［開く］で Gatekeeper を越えられないため、［このまま開く］か `xattr` を案内する。署名は D-47 のとおり未実施 |
| D-49 | **本会話の依頼に基づく判断（2026-11-26）。** Copilot（Microsoft Foundry・GitHub Copilot）で行う処理は、不足情報を残さない（FR-375）。原因は 3 つだった: (1)［Copilotで解決］のプロンプトが「最も根拠のある一部だけの保守的な案」を求め、推奨案が一部の課題しか扱わないと承認しても未解決が残った（大きいタスクを分割した回答も、どの案も全件を扱わなかった）。(2) KPI の尺度・方向・数値・責任者を人が入力する前提で、Copilot が空けた値は承認を止めていた。(3) データの補完は Copilot に「未取得」を認めていた。対応: 案ごとに未充足の項目を集合で求め、他の案の変更 → 成果物の欄の決定的な下書き → 不足分だけの追加の依頼（PARAM-201）の順で補う。空いた値は Copilot に再度尋ね、なお残れば D-46 と同じく規則による「BAS の仮置き」で埋める。課題に書かれた数値（`asis-reconcile` が照合する値）を規則より優先し、食い違う推定は置き換える（置き換えた値は Copilot の注記が引用してよい）。責任者は端末内の人物を優先し、いなければ役割・部門（人名は求めない）。データの補完は「未取得」の項目だけを再度尋ねる（PARAM-202）。事業目標のドラフトは期間を推定させ、なお空なら仮置きする | 本会話の利用者（依頼「Copilotで、全ての不足情報を必ず作成して埋める機能を実装してください。全てのCopilotあるいはMicrosoft FoundryやGitHub Copilotなどでの処理が対象です」） | 候補: (a) 推奨案をそのまま承認させる → 一部しか扱わない案が残り依頼に反する。(b) すべての案を 1 つの「全件の案」に統合する → Copilot が比べた複数の選択肢と推奨の理由が消える。(c) 案ごとに不足を補う（採用）。補った変更は案ごとに件数を示し、どの変更を足したか承認の記録に残る。維持する保護: 承認するまで保存しない、完了済みのタスクを後退させる変更は除く（補った変更から先に外す）、出典の無い課題には原因・KPI を作らない（一覧で示し、出典のタスクを先に解決させる）、推定を事実として記録しない。**見直す条件:** 仮置きの値が承認後に多く直される場合は規則（一割の改善・基準 100 の指数）を見直す。出典の無い課題が多い Project では、出典の付け方を先に Copilot で解決する導線を検討する | `src/modules/project/taskResolution.ts`（`completeResolution`・`coverChoices`・`valueNeeds`・`completionRequest`・`parseCompletion`・`provisionalDraft`・`MAX_COMPLETION_ROUNDS`）、`TaskResolutionDialog.tsx`（追加の依頼・一覧・［残りの不足を Copilot で作成］）、`dataFill.ts`（`requestFill`・`MAX_FILL_RETRIES`）、`objectiveDraft.ts`（`PROVISIONAL_HORIZON`）、`solutionDraft.ts`、`src/i18n/modules/dlv.*.ts` |
| D-50 | **本会話の依頼に基づく判断（2026-11-26）。** 一括作成の後に残るタスクも Copilot のドラフトで解決し、利用者の作業を承認か編集後の承認だけにする（FR-376）。原因: 一括作成はタスクごとに「推奨の文章」を保存していたが、文章は自動判定が読むデータ（関連付け・KPI・判定・決定・サインオフ）を変えないため、承認しても完了しなかった。対応: タスクのドラフトを「操作の列」（作成・関連付け・値の設定・欄・課題の判定・決定・サインオフ）として保存し、承認するまで適用しない。完了の判断は Copilot ではなく BAS の自動判定に任せ、全ドラフトを作業順に写しへ適用して判定する（ドラフトが他のタスクを完了させる・前提のドラフトを一緒に承認する・完了済みを後退させない）。操作は丸ごとの置き換えではなく関連付けの追加として持ち、別のドラフトが同じ課題を変えても上書きしない。状態の表示は Microsoft Design「UX design for agents」（確からしさと理由を見えるようにして過信を防ぐ、バックグラウンドの処理を見えるようにし制御できるようにする、一貫性）と Fluent 2（色だけに頼らない）に沿い、5 つの状態を同じアイコン・ラベルで全部品に使う | 本会話の利用者（依頼「‘タスク`として私が判断して入力すべき情報が作成されています。それも全て「ドラフト」としてAI機能で作成して完全に解決するようにしてください」） | 候補: (a) 推奨の文章をそのまま承認で完了扱いにする → 判定とデータが食い違い、後続のステップが空のデータを読む。(b) 一括作成でデータを直接変える → 承認の前に変わり、人の確認の原則（D-49 まで）に反する。(c) 操作の列を保存し、判定で確かめてから承認で適用（採用）。維持する保護: 人が書いた欄は置き換えない、根拠にない数値を Copilot の文から除く、確認記録の承認は「Copilot は聞き取り・合意をしていない」と示したうえでのサインオフ。**見直す条件:** 未対応のタスク（To-Be のユースケース、Project の KPI/OKR、解決策の種類・貢献・回収期間、追跡と文書）は既存の別ドラフトの画面で承認する。これらを同じ一覧で承認できるようにするか、回収期間の費用・効果のように規則で作ると判定に合わせた数値づくりになるものは引き続き人の入力とするかは、利用の結果で決める | `src/modules/project/taskDrafts.ts`（`applyTaskOps`・`taskStatuses`・`draftAllTasks`・`draftTask`・規則）、`taskDraftCommit.ts`（`approveTaskDrafts`）、`taskDraftsUi.tsx`（`DataStateBadge`・`TaskDraftLine`）、`TaskDraftDialogs.tsx`、`batchDraft.ts`（`tasks` の項目）、`src/i18n/modules/dlv.*.ts` |
| D-51 | **本会話の依頼に基づく判断（2026-11-26）。** AI を使ってデータを作る処理に、共通の「エージェントループ」（依頼 → 検証 → 通ったものを確定 → 足りない分だけ再依頼）を入れる（FR-377）。目的は、データの欠損を防ぐ・取得の精度を上げる・トークン量を抑える・実行を速くすること。確定した項目は二度と依頼せず上書きしない。再依頼は不足項目だけを求めるので、回答と入力が短い。進展がない（停滞）・回数（既定 3 回）・トークンの上限・中止で止め、修復に失敗しても、確定済みの項目は失わずにエラー（`IncompleteDraftError.partial`）で返す。ループは `src/ai/agentLoop.ts` の決定的なコードで、Copilot・Foundry など全ての提供元で同じに動く。まず成果物のドラフト（`requestDeliverableDraft`）と解決策のドラフト（`requestLiveSolutionDraft`）に適用した。続けて、項目ごとの修復を段階の要約（`requestLiveStepBrief`: 空の節だけ）と不足データの補完（`requestFill`: 手書きのループを共通ループへ置き換え）に、1 つの文書として返る回答の「理由つきの 1 回の訂正」（`askUntilValid`）をタスクの解決（`requestResolution`）と戦略の概観（`requestLiveOverview`）に適用した。KPI/OKR の補完（`fillLoop`）は既に不足項目だけを再依頼する専用のループを持つ。目標の収集（`classifyObjectives`）は不正な回答でも BAS の規則で採点する設計で欠損が出ない。公開情報の調査（`scripts/lib/research.ts`）は AI を呼ばない | 本会話の利用者（依頼「Copilotや Microsoft Foundry など、全ての AI を使ってのデータ処理や Tool 呼び出しなどをする機能に Agentic Loop の機能を実装してください。目的は、データの欠損を防ぎ、データの入手の精度を上げ、トークン使用量を抑えて、ジョブの実行速度を上げること」） | 候補: (a) Microsoft Agent Framework を組み込む → 対応言語は Python と .NET で、この アプリ（TypeScript と Node の中継）では別プロセスと別の実行環境が要り、配布（D-47・D-48）と顧客 PC への導入が重くなる。概念（計画・実行・検証・修復、チェックポイント、人の確認）は同じで、これを TypeScript で実装した（採用）。(b) 失敗したら全体を再実行する → 確定済みの項目まで作り直し、トークンと時間が増える。(c) 不足項目だけを再依頼する（採用）。**見直す条件:** 他の AI 機能（KPI/OKR・目標・タスクの解決・調査）への適用は、各機能の検証関数ができた順に広げる。TypeScript 版の Microsoft Agent Framework が一般提供されたら、`runAgentLoop` の置き換えを検討する | `src/ai/agentLoop.ts`、`src/modules/project/deliverableDraft.ts`（`requestDeliverableDraft`・`draftPrompt` の `only`）、`solutionDraft.ts`（`repairSolutionDraft`）、`tests/agent-loop.test.ts` |
| D-52 | **本会話の依頼に基づく判断（2026-11-26）。** 上部のステップを押したときの画面を「判断」ビューにし、問い・エグゼクティブサマリー・最小限のデータの図 1 つ・What-if だけを出す（FR-378、[設計](step-cockpit-study.md)）。(1) 優先順位は 7 基準の WSJF の形（5 基準の重み付き平均 × 時間的な切迫度 ÷ 規模）。重みはスウィング重み、予算と着手できる件数は点数に混ぜず 0/1 ナップサックの制約にする。(2) 推奨の確かさは、感度（1 位が入れ替わる重みの境目）と 1 位の確率（SMAA）で示す。(3) 最後のステップは、解決策ごとの対応策の種類 → アクションプラン → 開発の対応策の要求定義書（保存先フォルダーの `projects/<企業名>-<Project名>/`）。(4) 画面は Power BI・シナリオ計画のアプリの配置と Fluent 2・Microsoft Design「UX design for agents」に合わせ、既存の部品とトークンを使う | 本会話の利用者（依頼「画面上部の各ステップをクリックした際に、…What-if 分析の項目だけを表示させるようにしてください」「要求定義書を作成して、Projectの保存先のフォルダーに…保存をする機能」） | 候補: (a) 既存のパネルを削除する → 遅延コスト・助言・ハンドオフなど他の要求（FR-358・FR-364・FR-365 ほか）の表示が失われる。(b) 既存のパネルを折りたたむ → 1 画面に問いと関係のない見出しが並び、焦点が定まらない。(c) 判断ビューを既定にし、既存のパネルは詳細分析タブに移す（採用）。評価基準: (a) 影響度×実現性の 2 軸のまま → 規模・時期・確かさが入らず、CD3（FR-365）と結論が食い違う。(b) RICE → 到達の件数がない。(c) 7 基準の WSJF の形（採用）。2 軸の 1 位と食い違うときは画面で理由を示す。保存先: ブラウザーのダウンロードだけ → 依頼の「Project の保存先のフォルダー」に置けない。端末の保存先（FR-339）の下に Project ごとのフォルダーを作る（採用。上書きは確認、パスの部品を検査）。**見直す条件:** 合意した重みと評価者ごとの評価が集まったら、既定の重み（PARAM-211）とノイズ（評価のばらつき）を実測で置き換える。要求定義書の【要記入】が多く残る種類は、Copilot のドラフト（D-49 と同じ考え方）で埋める導線を検討する | `src/modules/project/whatIf.ts`、`kpiWhatIf.ts`、`actionPlan.ts`、`productionRequirements.ts`、`cockpitStore.ts`、`StepCockpit.tsx`、`WhatIfPanel.tsx`、`ActionPlanPanel.tsx`、`cockpit.css`、`StepDashboardScreen.tsx`、`scripts/lib/deviceLocation.ts`（`writeProjectFile`）、`scripts/lib/device.ts`（`files`）、`src/data/deviceStorage.ts`（`saveProjectFile`）、`src/i18n/modules/ck.*.ts` |
| D-53 | **本会話の依頼に基づく判断（2026-11-27）。** 左側メニューの「関係」を「業務プロセス」（`/process`、FR-380）に置き換え、「関係グラフと Twin」（`/graph`・`/twin3d`、3D の Twin と KPI タワー）を画面・機能・テストから削除する。(1) 図法は BPMN 2.0 のコラボレーション図（プールとレーン。社外の顧客・取引先は社外の帯、自社の部署は自社の帯に必ず分け、組織をまたぐやり取りは点線のメッセージフロー）に、VSM（バリューストリームマップ）のデータボックスとタイムラインを重ねる。業務の分析は「順序と担当」と「時間（処理と待ち）」の両方が要り、前者だけ（フローチャート）では改善量が、後者だけ（VSM）では組織と社外の分離が読めないため。(2) ズームは意味的ズーム（全体＝フェーズごとの合計 → ステップ → 詳細＝数値と入出力）とし、ボタン・キーボードでも操作できる（Shneiderman の「まず全体、次にズームと絞り込み、詳細は必要なときに」、Fluent 2 の Built for focus）。(3) 現状（ステップ1）とあるべき姿（ステップ2）は同じ配置の 1 枚の図で切り替え、各ステップを維持／改善／統合／削除／新規（ECRS）で表す。削除・統合したステップの前後は直接つなぐ。(4) 業務は一直線ではないので、手戻り・反復（例: 週次→毎日の計画見直し）をループとして描く。(5) 時間は工数（件数 × 1 件の処理時間）・FTE（160 時間/月）・人件費（単価は前提として入力）・手作業の媒体と隠れた小さな作業の数に換算し、ヒト・モノ・カネ・時間で比べる。(6) 各ステップを「入力 → 成果物」の関数として見て、媒体と隠れた小さな作業（Excel を配って記入してもらう等）を記録する。解決策（製品）は扱わない。(7) 第三者による確かめとして、ステップ時間の積み上げを KPI の現在値（現状）・目標値（あるべき姿）と突き合わせ、差が 20% を超えたら表示する（どちらが正しいとは仮定しない）。(8) データは既存の `extensions.workflow` を後方互換で拡張し（追加項目はすべて任意）、Project での編集はスコープ付きストア `process.workflow` に保存してパックは書き換えない。Projectパックの生成（アプリ内の生成と Microsoft 365 Copilot のプロンプト）も同じ形を出し、数値は資料にあるものだけ、あるべき姿は「資料の目標（stated）」と「仮説（hypothesis）」を分ける。取得報告の区分 `graph` は `workflow` に置き換え、古い報告の `graph` は読み込める（`workflow` がない古い報告は警告のみ） | 本会話の利用者（依頼「画面左側のメニューの[関係]は、[業務プロセス]に名称を変更してください」「As-IsとTo-Beとで業務フローがどの様に改善できるかを表示します」「顧客や取引先といった外部要因と、自社内の業務プロセスと関連組織とは必ず分離して表現」「[関係グラフとTwin]の機能も削除してください」） | 候補: (a) 関係の画面に業務の流れのタブを足す → 依頼は「全面刷新」で、顧客 → 案件 → 請求の連鎖図は業務の分析に使えない。(b) フローチャートだけ → 時間と資源の効果が読めない。(c) VSM だけ → 社外と自社の分離、組織間の引き継ぎが読めない。(d) BPMN のプール・レーン ＋ VSM の時間（採用）。データ: 新しい拡張 `extensions.process` を作る → Work IQ の区分・準備度・救済処理（`workflow`）と二重になる。既存の `workflow` を拡張（採用）。関係の表と編集ダイアログは、ステップのタスクからの修正の入口として `/relations`（メニュー非表示）に残す。**見直す条件:** システムのイベントログ（案件 ID・作業・時刻）が取れる顧客では、プロセスマイニング（例: Power Automate Process Mining）で現状のステップ・時間・ばらつきを置き換える。FTE の換算時間・突き合わせの許容差は実測で見直す | `src/modules/process/`（`model.ts`・`ProcessMap.tsx`・`HoverCard.tsx`・`ProcessPanels.tsx`・`StepEditor.tsx`・`store.ts`・`demo.ts`）、`src/data/extensionSchemas.ts`（`WorkflowExtension`）、`src/data/verify.ts`、`src/data/collection.ts`、`src/modules/project/packGenerate.ts`、`docs/copilot-customer-pack-prompt.md`、`src/screens/Relations.tsx`、`src/app/modules.ts`、`tests/process.test.ts`、`e2e/process.spec.ts` |
| D-54 | **本会話の依頼に基づく判断（2026-11-27）。** 監査の指摘のうち、課題の評価の論理そのもの（G1〜G4・G9）を実装する（FR-383）。(1) G1: 業務分析レポートの優先度を緊急度にも写すのをやめ、緊急度は利用者が評価するまで未評価にした（同じ値が点数の 5/6 を占め、出所を「レポート」と誤って示していた）。(2) G2: 緊急度は Ansoff（1980）の定義どおり「影響が出るまでの期間」と「対応に要する期間」の比較で決める。対応に要する期間は CD3（FR-365）の残り期間と同じ値・同じ経路を使い、新しく持つのは影響が出るまでの月数（`impactMonths`）だけ。パックの実体には項目を足さず、既存の `delayEstimates`（人）と `extensions.delayCost`（資料の引用付き）を後方互換で拡張した。拡大性は KPI の基準値 → 現在値で示す。(3) G3: Ansoff の表 5 で対応区分を決め、行動の外（監視・定期確認・外す）の課題を FR-364・FR-365 の計算から除く。影響度の低い課題はどの行でも行動にならないので、緊急度が未評価でも外す。(4) G4: 【仮評価】の課題は根拠なしとして揺らし、評価の定義（PARAM-219）を作成の規則と画面に置いた。(5) G9: 方法の出典に Ansoff 1980・Dutton & Duncan 1987・Jackson & Dutton 1988（DOI は Crossref で確認）・Kepner-Tregoe を加えた | 本会話の利用者（依頼「アプリケーションの監査結果を深く理解をして、アプリケーションの分析機能を強化してください」「「より大きく」ではなく「より深く」したい」） | 候補: (a) 緊急度を KPI の期限（What-if の PARAM-212）から作る → 対応に要する時間を見ず、期間を入れていないサンプルでも区分が勝手に変わるため不採用。(b) 影響度×実現性の加算に緊急度を 3 つ目の重みとして足す → 補償型のままで、影響度の低い課題が残る（監査 G3）ため不採用。(c) Ansoff の表で区分 → 区分の中で今の順位（採用）。表の「外すか定期確認」「定期確認か監視」は注意を多く払う方にした。影響度 3 の課題は、緊急度を評価すると表どおり監視・定期確認になる（Ansoff の表は経営の戦略課題向け）。期間を入れない限り順位は変わらない。対象外: 状況類型（G5、利用者が状況を選ぶ画面と重みの設計が要る）、共通原因（G6、原因の階層を持たない）、論点化（G7）、機会の区別（G8）。**見直す条件:** 利用者が影響度 3 の課題を「監視」と判定されても着手するなら、現場の改善と経営の戦略課題で表を分ける。顧客の計画周期が分かれば PARAM-218 を置き換え、評価者間のずれを測ったら PARAM-219 を見直す | `src/modules/project/issueTriage.ts`（`analyzeTriage`・`ANSOFF_TABLE`・`RATING_ANCHORS`・`projectTriage`）、`IssueTriage.tsx`、`decisionSupport.ts`（`rankIssues`）、`priorityAnalysis.ts`（`analyzePackPriority`・`triage`）、`priorityRobustness.ts`（`evidenceLevel`）、`priorityBrief.ts`、`CostOfDelay.tsx`（見積もりの `impactMonths`）、`packGenerate.ts`（規則）、`src/data/extensionSchemas.ts`。検証: `tests/issue-triage.test.ts`、`tests/pack-generate.test.ts`、`e2e/project-step-dashboard.spec.ts`（FR-383） |
| D-55 | **本会話の依頼に基づく判断（2026-11-27）。** D-54 で対象外にした監査の G5〜G8 を実装する（FR-385）。利用者の依頼は「人が判断するための全てのデータを画面に表示」と「ドラフトのデータの作成を AI で必ず実装」。(1) 1 つの画面（現状分析の詳細）に、事業の状況（Watkins の STARS）・crux（Rumelt）・課題ごとの論点（Minto の問い・決める人・初期仮説・反証条件）と枠組み（Jackson & Dutton の脅威／機会・制御）をまとめた。判断材料（KPI の推移・SWOT・区分・共通原因・課題ごとの評価・KPI・原因・出典）を判断の隣に置き、判断とデータの食い違いを警告する。(2) 判断は飾りにせず計算につなぐ: 確定した状況は FR-383 の計画周期（PARAM-220）に、確定した crux は区分の中の並びに効く。(3) Copilot は 1 回の JSON で全部品を作り、部品ごとに検査して抜けた部品だけを聞き直す（D-51）。なお残る部品は D-46・D-49 と同じく規則による仮置き（ラベル付き）とし、抜けを残さない。(4) 承認するまで確定しない。まとめて承認しても人の判断は上書きしない（D-50 と同じ保護）。由来（Copilot・BAS の仮置き・人）と日時・人を記録する。(5) 全ステップの一括作成に社内向けのジョブとして加えた（D-41 と同じく `deliverableDraft` の用途で、回数・間隔・入力の制限なし）。AI の新しい用途を足さないのは、中継と利用制限の変更を避けるため | 本会話の利用者（依頼「`## 対象外にしたもの`: 必要です。人が判断するための全てのデータを画面に表示することと、ドラフトのデータの作成をAIで必ず実装してください」） | 候補: (a) 4 つを別々の画面と AI の呼び出しにする → 判断材料が重なり（課題・KPI・原因）、呼び出しも 4 倍になるため不採用。(b) 状況類型で影響度・実現性の重みを変える → 重みの値に根拠がなく、SMAA の結果がサンプルでも変わるため不採用。計画周期（Ansoff の定義にある量）だけを変えた（採用）。立て直しで周期が短くなると、余裕が周期を超える課題は監視に回る（調査 §3.2「立て直しでは現金と費用の論点に集中し、それ以外は監視」と一致）。(c) 規則の仮置きを出さず空欄で残す → 依頼「必ず」に反し、承認しても論点のない課題が残るため不採用。**見直す条件:** 人が仮置きを多く書き換えるなら規則を見直す。決める人の人名検査は端末内の人物の名前だけで、未登録の人名は防げない。状況ごとの計画周期は顧客の実際の見直しの周期で置き換える | `src/modules/project/issueDiagnosis.ts`（`diagnosisEvidence`・`diagnosisContext`・`verifyDiagnosis`・`draftDiagnosis`・`ruleDiagnosis`・`approveDiagnosis`・`useDiagnosisDrafts`）、`IssueDiagnosis.tsx`、`deliverables.ts`（`situation`・`crux`・`framings`）、`issueTriage.ts`（`SITUATION_CYCLE_MONTHS`・crux の並び）、`batchDraft.ts`（`diagnosis` のジョブ）、`BatchDraftDialog.tsx`。検証: `tests/issue-diagnosis.test.ts`、`tests/project-batch-draft.test.ts`、`e2e/project-step-dashboard.spec.ts`（FR-385）、`e2e/project-batch-draft.spec.ts` |
| D-56 | **本会話の依頼に基づく判断（2026-11-27）。** AI 基盤の Hill Climb を［AI First Analytics］（`/aifirst`、FR-386）として実装する。(1) 可視化は上から見た山の等高線図にした。依頼は「直線的なアプローチではないので誤解をうけない」こと。階段・矢印・工程表は一本道と順番を示し、レーダーチャートは軸の並びで面積が変わって誤解を招く（成熟度は層ごとの横棒と能力の一覧で示す）。等高線図は、複数の業務が別々の高さにいること、現在地より先に済んだ確認項目、山頂を含むどの高さでもループが回ることを 1 枚で示せる。(2) ループは業務ごとに判定し、マーカーの 4 区分・詳細の循環図・評価の推移で示す（Satya Nadella 2026-06-14 の hill climbing machine＝業務の成果に結びついた非公開の評価による学習ループ）。(3) 現在地は自己申告の段階ではなく、確認項目（業務の確認・能力の状態・アプローチ）から決め、根拠と自己申告を区別する。未評価は「なし」と数えない。(4) 段は固定の工程ではなく入口と出口の条件で判定し、先の段の確認項目を先に済ませてよい（4P の「固定した一直線の道ではない」、AI Maturity Assessment の「柱ごとに不均等」）。(5) 整える順序は解決策の必要から導き、前提の順の波と「価値 ÷ 手間」で並べる（製品の固定の順ではない）。手間（1〜3）は仮定。(6) 一直線の 4 フェーズとの比較（逆向きの依存 7 件など）を画面に出し、誰でも同じ表で数え直せるようにした（第三者による確かめ） | 本会話の利用者（依頼「[AI First Analytics]として新規の項目を作成して、この調査結果を実装してください」「Hill Climbについては、Loopを含めた全体像と、自社あるいは自組織の現在地を可視化することが重要です。直線的なアプローチではないので誤解をうけないようなVisualizationを選択してください」） | 候補: (a) 段階の階段図・ガント → 一本道に見えるため不採用。(b) 層のレーダーチャート → 面積が軸の順で変わり、未評価と「なし」を区別できないため不採用。(c) 業務 × 段の表だけ → ループが見えないため、同じ内容の表として併記に留めた。(d) 等高線図＋ループのマーカー＋同じ内容の表（採用）。データ: 業務を新しいエンティティにする → スキーマ全体と検証に及ぶため、拡張 `extensions.aiPlatform` に業務を持たせた。業務が保存されていなければ AI を使う解決策から作る。**見直す条件:** 顧客の評価の実データ（Foundry の評価結果・Copilot Analytics・Purview の報告）を取り込めるようになったら、確認項目の手入力を取り込みに置き換える。能力の手間の重みは実績で見直す。Microsoft 365 Copilot 向けプロンプトの 8,000 字は、利用者が貼り付ける入力欄で末尾（届け方）が切れないための、このリポジトリの安全側の予算（Microsoft が公表するチャット欄の上限ではない。組織のプロンプトの Prompt 欄と Copilot Studio の指示が 8,000 字で、チャット欄は 8,000〜16,000 字とする二次情報がある。費用の上限ではない）。本変更の前から超過していたため（ja 8,404・en 8,941）、重複を縮めて ja 7,474・en 7,953 に収め、Copilot 向けの aiPlatform は capabilities だけにした。利用者のテナントの Work モードで実際の上限を確かめられたら、`tests/pack-import.test.ts` の予算と、省いた areas・業務プロセスの注意書きを戻すかを見直す | `src/modules/aifirst/`（`model.ts`・`HillMap.tsx`・`AiFirstScreen.tsx`・`store.ts`・`demo.ts`・`aifirst.css`）、`src/data/extensionSchemas.ts`（`AiPlatformExtension`）、`src/data/verify.ts`、`src/data/collection.ts`、`src/modules/project/packGenerate.ts`（規則と修復）、`docs/copilot-customer-pack-prompt.md`、`src/app/modules.ts`。検証: `tests/aifirst.test.ts`、`e2e/aifirst.spec.ts` |
| D-57 | **本会話の依頼に基づく判断（2026-11-27）。** 生成 AI が返す JSON の `null` は「値なし（省略）」として扱い、アプリ全体で 1 か所（`src/ai/modelJson.ts`）で処理する。根本原因: Projectパックの生成（経過 25 分・約 50 万トークン）の「検査と修正」で、業務プロセスの応答が `"laborCostPerHourJpy": null`・`"laborCostEvidence": null` を返した。スキーマは `.optional()`（省略は可・null は不可）のため検証に失敗し、(a) 修復の呼び出しに null の欄を「誤り」として送った、(b) 修復の指示が「正当化できなければ `{"fixes":[]}`」と言いながら空の修正をスキーマ（`min(1)`）が拒んだ、(c) 必須の数値が欠けたとき（不足）は修復せずに失敗する、の 3 つが重なり、生成全体が保存されずに終わった。モデルは「不明なら省略」と指示しても null を書くことがあり、これは指示ではなく境界の規約で吸収すべき差である。決定: (1) `dropRejectedNulls(schema, value)` は、スキーマが拒む null（任意の欄・一覧の要素）だけを取り除く。`.nullable()` の null は残し、必須の欄の null は従来どおり失敗にする（値を作らない）。(2) AI の応答を zod で検証する全箇所は `parseModelOutput`／`parseModelOutputOrThrow` を、コードフェンスを外す箇所は `parseModelJson` を使う。パックの生成・取り込みは共通の `normalizePack` で、エンティティ（`Entity`）と拡張（`EXTENSION_SCHEMAS`）ごとに同じ処理をし、取り込み画面に件数（`nullDropped`）を示す。(3) 業務プロセスの修復は、スキーマの誤りの次に、まだ足りない必須の欄（`workflowGaps`）も修復の呼び出しで埋める（数値は概算の仮置きで、根拠は estimate と表示）。空の修正一覧は受け付け、残った不足を名前つきで示す。(4) 全文の監査（2026-11-27、利用者が示したエラー全文）で、null 以外に 2 点が見つかった。(a) `laborCostEvidence.status` が許可値以外（zod 4 は null・欠落・未知の文字列を同じ「Invalid option」で示す）。根拠（`evidence`・`laborCostEvidence`・`minutesEvidence`・`participantsEvidence`・`rateEvidence`）と `basis` はアプリが自分で判定し直す値なので、不正なものは修復に回さず取り除き、数値は概算（estimate）と表示する。(b) 14 ステップの現状・あるべき姿の数値がすべて null で、不足は 1＋14×5×2＝141 件。修復 1 回の上限 50 件では 2 回で埋まらないため、上限を 400 件にし、文脈はステップごとに 1 回だけ渡す（見積もりの根拠になるステップ名と作業内容）。また、修正の一部に不要な項目があっても全体を捨てず、その項目だけを飛ばす（頼んでいない欄は従来どおり変えない）。(5) 規約を守らせるため、`tests/model-json.test.ts` が、モデルの応答を読んで zod で検証するモジュールが `modelJson.ts` を使っていること、独自にフェンスを外していないことを検査する。 | 本会話の利用者（依頼「根本原因を確定させて、永久に同じ問題が、この画面だけでなく、このアプリケーションの中で発生しない対策を立案して、検証をして、それを実装してください」） | 候補: (a) スキーマの全 `.optional()` を `.nullish()` に変える → 保存データの型が `null` を含み、表示・計算の全箇所に影響する。(b) 応答の null を一律に消す → 意味のある null（`.nullable()`）を壊す。(c) プロンプトで null 禁止を強める → 守られない前提で起きた問題なので単独では不十分（補助として業務プロセスの指示に追記）。(d) スキーマが拒む null だけを境界で消す（採用）。不足の欄は従来どおり完成を必須とし（FR-380）、修復の呼び出しで埋める。**見直す条件:** 修復後も不足が残る失敗が実測で続く場合は、生成全体を失わずに不足を明示して保存する方式を検討する | `src/ai/modelJson.ts`、`src/modules/process/workflowDraft.ts`（`completeWorkflowWithRepair`）、`src/data/packImport.ts`（`normalizePack`）、`src/data/verify.ts`（`EXTENSION_SCHEMAS`）、AI 応答の各解析箇所（`measurement.ts`・`generate.ts`・`ProcessAiPanel.tsx`・`kpiAdopt.ts`・`objectiveDraft.ts`・`overviewModel.ts`・`companyAlignment.ts`・`dataFill.ts`・`solutionDraft.ts`・`taskDrafts.ts`・`taskResolution.ts`・`formDraft.ts`・`packGenerate.ts`・`companyAnchor.ts`・`issueDiagnosis.ts`・`valueExplain.ts`・`valueModel.ts`・`review.ts`）。検証: `tests/model-json.test.ts`、`tests/process.test.ts` |
| D-58 | **本会話の依頼に基づく判断（2026-11-28）。** 業務プロセスの ID の重複と、存在しない先への参照は、失敗にせず、決まった規則で自動的に直してから検証する。根本原因: 生成の「検査と修正」で `Duplicate workflow ids` により業務プロセスが失敗し、約 18 分・47 万トークンの生成が保存されずに終わった。`assertWorkflowReferences` が ID の重複・存在しない参照を例外として投げ、修復の呼び出しに回らない経路だった。結合（`mergeWorkflow`）も、既存との重複だけを除き、モデルの回答の中の重複（同じ ID の段・部署・フェーズ・ループ）は除いていなかった。メッセージも重複した ID を示さなかった。同じ経路には、存在しない `next`・統合先・レーン・フェーズ・成果物の相手先・ループの端の参照もあった。決定: (1) `makeIdsConsistent` が、回答の中で ID が重なる項目のうち、まったく同じ内容は 1 件にまとめ、内容が違うものは内容を保ったまま空いている ID（`-2`、`-3`）に付け替える。(2) 存在しない先への参照は、その参照だけを取り除き（段は残す）、レーン・フェーズのように必須の値は不足として修復の呼び出しで埋める。既存の業務プロセスの ID は「存在する」ものとして扱う。(3) モデルの呼び出しは使わず、修復の各回の前と `completeWorkflow` で必ず通す。(4) `assertWorkflowReferences` は最後の安全網として残し、重複した ID を示す。 | 本会話の利用者（依頼「根本原因を調査して、二度と発生しないようにするための修正をしてください」） | 候補: (a) 重複を修復の呼び出しでモデルに直させる → 件数が多いと失敗し、規則で決まる直しにモデルは不要。(b) 重複を失敗にする（従来）→ 25 分の生成を失う。(c) 規則で直す（採用）。重複した ID の別の内容は捨てずに残すため、利用者の確認が必要な内容は失われない（`engagements` の `keepDistinctEngagements` と同じ方針）。 | `src/modules/process/workflowDraft.ts`（`makeIdsConsistent`・`assertWorkflowReferences`）。検証: `tests/process.test.ts` |
| D-59 | **本会話の依頼に基づく判断（2026-11-28）。** Projectパックの取り込み（FR-302）は、Copilot が書きうる「書き方の違い」を、事実を変えずに決まった形へ直してから検証する。根本原因: 取り込みの監査で、生成 Prompt どおりに書かれうる 35 通りの入力のうち 4 通りしか取り込めなかった。Prompt は「表示文は {ja,en}」と指示する一方、拡張の一部（coreObject・architecture・okr.orgUnits の名前、okr の target など）は文字列だけを受け付け、`toBe.change` の許容値は Prompt に無かった。アプリ内の正規化は CLI の自己修正より弱く、`KPI-01`・`2025/04/01`・`¥1,200,000`・明るいブランド色で全体が止まった。出典 1 件の不備は依存関係の印のない 99 件のエラーになり、null のエンティティ 1 件で画面が真っ白になった。(1) `repairModelShape`（`src/ai/modelJson.ts`）: スキーマの検証エラーを起点に、数値↔文字列、{ja,en}→文字列、1 件→一覧、日付・数値の表記、列挙値の大文字小文字、任意項目の空文字と日まで分からない日付の省略を試し、その場所がスキーマに通るときだけ残す（通らなければ元に戻すので、本当の誤りは誤りのまま）。文字列→{ja,en} はエンティティ・ブランド・パック本体だけ（拡張は任意項目だけのオブジェクトが多く、何でも通るため）。(2) id は英小文字とハイフンに直し、参照（エンティティ・flows・optimization・拡張）も同じ規則で直す。(3) ブランドの前景色は FR-060 と同じ規則で補う。(4) 直した内容は注記に経路と元の値を示す。(5) 無効な項目を指す参照には dependsOn を付け、修正用 Prompt から外す。(6) PART は鍵の順番を問わず比較し、「PART k/N」も読む。packId だけの JSON（manifest など）はパックの一部にしない。(7) 既存の会社データと合わせたパックを保存前に検証し、合成で生じるエラーがあれば取り込まない。 | 本会話の利用者（依頼「推奨する対策の順序: 全て順番に実行してください」） | 候補: (a) CLI の selfCorrect をそのまま使う → 出典のない数値に「サンプル使用」の出典を付け、壊れた参照を消すため、事実が変わる。(b) 拡張スキーマを {ja,en} に広げる → 文字列を前提にする画面・計算が多い。(c) 規則で書き方だけを直し、効かない直しは戻す（採用）。意味の解釈が要る値（`toBe.change` の "automate"、小数の人数、空の必須項目）は直さず、Prompt に許容値を足す。 | `src/ai/modelJson.ts`（`repairModelShape`）、`src/data/packImport.ts`（`normalizePack`・`composedImportProblems`）、`src/data/verify.ts`（`viaDisabled`）、`src/modules/project/PackDataScreen.tsx`、`src/ui/ErrorBoundary.tsx`、`docs/copilot-customer-pack-prompt.md`。検証: `tests/model-json.test.ts`・`tests/pack-import.test.ts`・`tests/error-boundary.test.tsx`・`e2e/pack-import.spec.ts` |
| D-60 | **本会話の依頼に基づく判断（2026-11-28）。** (A) 修正前からある不具合を根本から直す。`verify → companyAnchor/companyAlignment → packImport → verify` の値の import 循環で、E2E の 2 ファイル（`project-deliverables`・`project-batch-draft`）が読み込めず、Playwright は 1 件も実行せずに止まっていた（循環は読み込む順で壊れるため、アプリと単体テストでは気づけない）。`extractJson` を依存のない `src/data/jsonExtract.ts` に移し、`PRIORITY_WEIGHTS` も葉のモジュールに移して、`src` に値の循環を 0 にした。`tests/module-loading.test.ts` が循環と、E2E が読み込むモジュールの単独読み込みを検査する。再び動いた E2E で見つかった不具合も直した: 作業台（Step 2）で別のステップのタスクを試算すると、そのステップが現在のステップから外れて ToDo の帯から消えた（`simStep` があるときは現在のステップを変えず、帯も試算中のステップを示す）。成果物のドラフトの進み具合が、FR-380 で加わった業務プロセスの作成を示さず「2 回のうち 1 回目」と誤っていた（作業を順に名前付きで示す）。古くなった E2E の期待（帯の見出し、一括作成の業務プロセスの順番）は今の設計に合わせた。(B) 取り込みで値をそのまま使えないときは、エラーにせずドラフトを推論する（利用者の依頼）。`inferModelDrafts`（`src/ai/modelJson.ts`）は D-59 の形の修復と同じく、スキーマのエラーを起点に直し、その場所がスキーマに通るときだけ残す。選択肢にない値は同義語の表（日本語を含む）→ 綴りの近さ → 最も近い選択肢の順に選び、整数でない人数は四捨五入、0〜1 の値に書かれた百分率は 100 で割り、ほかの範囲外は上限・下限に合わせ、必須の空文字は「要確認」と仮置きする。PART の値の食い違い（エンティティ・地域・拡張・会社・packId・業務分析レポート）は最初に読んだ値を使い、ほかの値を残す。すべてを元の値・使った値・根拠・確からしさとともに `extensions.importDrafts` に記録し、警告 DRAFT と取り込み画面の一覧で示す。PART の番号が読めない・一覧でない・PART が足りないときは回答が欠けているので、従来どおり取り込まない。(C) ⑦ 出典が必要なのは数値を書いたエンティティだけ（FR-115 の「出典のない数値」）。⑨ 同じ企業のほかの Project が共通データを使っていなければ、再取り込みの既定を「このパックの内容で上書きする」にし、推奨と理由を表示する。⑩ 検査結果の原因と対処を日本語で表示する（`src/data/messages.ts`。英語の文をキーにした 1 つの表が日本語の文を持ち、verify.ts と packImport.ts は `T(キー, 引数)` だけで文を作る。日本語のない文・プレースホルダーの食い違いは型エラーで書けず、実行時は翻訳がなくても失敗せず英語で表示する。スキーマの文は zod の日本語ロケール。`tests/messages.test.ts` が型の保証・プレースホルダーの一致・CLI の英語出力を確かめる）。⑪ 保存に失敗したら、その取り込みで作った企業・Project を消す（`importDestination.ts`。生成ダイアログと共通）。端末への保存の失敗は従来どおりアプリ全体を止める。⑫ UTF-16・Shift_JIS のファイル、コメントと末尾カンマを含む JSON、文字列中に ``` を含む JSON、`~~~` の囲み、閉じていない最後のブロックを読み、ロゴは ./・\\・上位フォルダ・大文字小文字・同名で 1 つだけのファイルでも見つける。 | 本会話の利用者（依頼「全て完全に修正をしてください」「エラーにせず、ドラフトとしてのデータを推論して作成をしてください」「着手してください」） | 候補: (a) 推論せず取り込みを止める（D-59 まで）→ 利用者の指示に反し、Copilot に出し直させる往復が残る。(b) 推論した値を事実として保存する → 誤りに気づけない。(c) 推論したドラフトとして根拠と確からしさを残し、警告で示す（採用）。端末への保存の失敗は、データ保護（空のデータで続けない）を優先してアプリ全体を止める既存の設計を変えない。 | `src/data/jsonExtract.ts`、`src/data/textDecode.ts`、`src/data/messages.ts`、`src/ai/modelJson.ts`（`inferModelDrafts`）、`src/data/packImport.ts`（`mergeParts`・`inferDrafts`）、`src/data/extensionSchemas.ts`（`ImportDraftsExtension`）、`src/data/verify.ts`、`src/data/zipRead.ts`、`src/modules/project/PackDataScreen.tsx`・`importDestination.ts`・`ProjectPackImportDialog.tsx`・`deliverablesUi.tsx`・`StepDashboardScreen.tsx`・`priorityWeights.ts`。検証: `tests/module-loading.test.ts`・`tests/messages.test.ts`・`tests/model-json.test.ts`・`tests/pack-import.test.ts`・`tests/zip-read.test.ts`・`e2e/pack-import.spec.ts`・`e2e/project-deliverables.spec.ts`・`e2e/strategy-portal.spec.ts` |
| D-61 | **本会話の依頼に基づく判断（2026-11-29）。** D-58 の後も、Projectパックの生成が「検査と修正」で `Duplicate workflow ids (stages): stage-account-brief, stage-closeout` により失敗した（約 23 分・48 万トークン）。根本原因: D-58 の規則はモデルの回答だけに適用され、既存の業務プロセス（`existing`）には適用されていなかった。生成では、段階 A（基盤）と段階 B（業務）の回答を `mergeParts` の `mergeExtension` で結合したものが `existing` になる。この結合は、内容がまったく同じ項目しか 1 件にまとめない。段階 B は段階 A の回答を見て同じ段を書き直すので、同じ ID で内容の違う段が 2 件残っていた。スキーマも ID の重複を拒まないため、補完の最後の `assertWorkflowReferences` で初めて止まった。決定: (1) 発生源の修正。後の部分（段階 B・後の PART）が前の部分と同じ ID で書いた拡張の項目は、同じ項目として項目ごとに結合する。値が食い違うときは最初の値を使い、ほかの値は代替案として残す（D-60 と同じ。`importDrafts` に記録する）。一覧は和集合にする。1 つの部分の中の重複は、各拡張の規則（D-58・`keepDistinctEngagements`）に任せる。(2) 入口の防御。業務プロセスの補完（`completeWorkflowWithRepair`・`completeWorkflow`）とプロンプト（`workflowForPrompt`）でも、既存の業務プロセスに D-58 の規則を `consistentWorkflow` で適用する。1 つの回答の中の重複や、取り込み・保存済みのパックでも同じ失敗が起きないようにするため。 | 本会話の利用者（依頼「根本原因を追究して、二度と同じエラーが発生しない恒久対策を実装してください」） | 候補: (a) 補完の最後の検査を外す → 重複した段が画面と計算に残る。(b) 段階 B の重複を別の ID に付け替える → 同じ段が 2 つに分かれる。(c) 同じ ID は同じ項目として結合し、食い違いは代替案として残す。あわせて入口でも D-58 の規則を適用する（採用）。 | `src/data/packImport.ts`（`mergeParts` の `mergeExtension`）、`src/modules/process/workflowDraft.ts`（`consistentWorkflow`）。検証: `tests/pack-generate.test.ts`（段階 A・B が同じ ID の段を書く再現）・`tests/pack-import.test.ts`・`tests/process.test.ts` |
| D-62 | **本会話の依頼に基づく判断（2026-11-29）。** Projectパックの検査（`verifyPack`）は業務プロセスの各段の ID 一意性を検査し、重複を `DUPLICATE_ID` のエラーとして保存前に報告する。重複項目の ID と JSON path を示し、英語・日本語の原因と修正方法を `messages.ts` で提供する。スキーマ単体では ID 重複を検出できないため、配列を走査する検査段で防ぐ。 | 本会話の利用者（依頼「検査にも加えてください」） | 候補: (a) 生成時だけ重複を補正する → 取り込み・既存データの検査では見落とす。(b) スキーマの構造を変更する → 複数箇所の入力経路と診断形式に影響する。(c) 共通のパック検査に明示的な重複チェックを追加する（採用）。 | `src/data/verify.ts`、`src/data/messages.ts`。検証: `tests/process.test.ts`、`tests/messages.test.ts`、`tests/pack-generate.test.ts`、`tests/pack-import.test.ts` |
| D-63 | **本会話の依頼に基づく判断（2026-11-29）。** Projectパックの作成は、データの不足を理由に失敗して終わらない。すべての欄を、取得した資料の値で埋めるか、推察したドラフト（推計であることと推計方法を記録）で埋める。D-57 の「見直す条件」（修復後も不足が残る失敗が実測で続く）に当たるため、その方針を変える。根本原因: 業務プロセスの数値 141 件のうち、修復の呼び出しが埋めたのは `people` の一部だけで、時間・待ち・件数・一次合格率と時間単価は埋まらなかった。修復の指示が「値を出せなければその項目を省いてよい」と許していた。最後の回は残った不足を例外にしており、モデルに依存しない最終の補完がなかった。監査（生成の全経路で、不足が残ると失敗して終わる箇所）: (a) 業務プロセスの修復の最後の回（今回）、(b) 検査と修正の後に業務プロセスの欄が欠けたときの `Workflow completion was lost during verification`、(c) 5 手法の分析で、手法やカテゴリが欠けたり、1 項目が読めなかったりしたときの `invalidAnalysis`。決定: (1) 修復の指示から「省いてよい」を外し、すべての項目に値を求める。(2) 2 回の修復の後は `settleWorkflow` で決まった規則により確定する。スキーマが拒む値は取り除く。必須の値が欠けた部分は、それを持つオブジェクトだけを 1 段ずつ取り除き、ステップは残す。残った不足は `fillWorkflowGaps` で推察する: 数値は他のステップの中央値（なければ既定値 `DRAFT_METRIC_DEFAULTS`）、あるべき姿の数値は現状と同じ値（変化なしの仮定）、時間単価は仮置きの 4,500 円/時。どの数値にも根拠 `estimate` と推計方法（「自動補完のドラフト…」）を記録する。担当レーンとフェーズは前のステップから、入力は前のステップの出力から引き継ぐ。説明・作業・出力・データは「要確認」と明記したドラフトにし、あるべき姿は `keep`・`hypothesis` にする。`draftNote` に補完した項目数を示す。(3) (b) は失敗にせず、同じ補完の後に検査し直す。(4) (c) は、重複した手法は最初の結果を使い、読めない項目は飛ばし、1 言語だけの文は両方の言語に使い、評価は 1〜5 に収める。欠けたカテゴリには「【ドラフト・要確認】」と明記した中立の評価 3 の項目を作る。 | 本会話の利用者（依頼「全てのデータを取得するか、無い場合は推察をしてドラフトの状態のデータを作成するかを必ず行って、全てのデータを必ず埋めるようにしてください」） | 候補: (a) 修復の回数を増やす → モデルが推計を断る限り埋まらず、時間とトークンが増えるだけ。(b) 不足を空欄のまま保存する → 要件（全データを埋める）に反し、計算と画面が欠ける。(c) モデルの修復の後に、決まった規則で推察したドラフトを推計の印とともに置く（採用）。推計は事実として表示しない（D-57 の estimate 表示）。通信の失敗・中止・検査で直らない構造上の誤りは、従来どおり失敗として示す。 | `src/modules/process/workflowDraft.ts`（`settleWorkflow`・`dropRejectedValues`・`fillWorkflowGaps`・`repairPrompt`）、`src/modules/project/packGenerate.ts`（`analysisDataFrom`・検査後の業務プロセスの補完）。検証: `tests/process.test.ts`（実測の再現: 修復が `people` だけを返す）・`tests/pack-generate.test.ts`・`e2e/pack-generate.spec.ts`（修復できない業務プロセスでも保存される） |
| I-4 | 被写界深度は「見送り」を推奨していたが、既定で無効・High 品質と演出が有効なときだけ使え、FPS が下がると最初に切る形なら KPI-5 を損なわないため実装に変更 | 利用者が AI に一任 | — | 3D ビュー |

**D-37 認証・設定の補足（2026-11-20、利用者の追加依頼。上の独立接続と合成試験必須の判断を置き換え）:** AI 設定の Foundry 共通接続に成功したら、Decision モデルの選択欄だけを表示する。Speech・Vision の設定項目、各サービスの試験・同意・役割付与の操作、Decision の手入力と長い説明は削除する。読み取り専用でリソース・権限・デプロイを確認し、欠落・拒否は管理者への Azure セットアップ依頼、確認不能は通信等の確認案内とし、正常時は説明を増やさない。モデルは選択で保存、「使用しない」で解除し、選択のための有料試験は送らない。参照権限の確認を推論権限の証明とはしない。後から推論が拒否された場合も管理者への案内を示す。共通リソース・認証・テナント・現在のキーに結び付く署名と、実データを送る際の同意・実接続・予算は維持する。旧 Speech の個別接続の廃止・削除も維持する。根拠: [公式の認証手順](https://learn.microsoft.com/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision#call-the-decision-api)。操作と保管は [リレー設定](relay-config.md#microsoft-foundry-decision)、検証は `tests/ai-relay.test.ts`・`e2e/ai.spec.ts`。

### 0.1 D-9〜D-11 の選択肢と選んだ理由（2026-11-09）

**D-9 成果物のドラフトの実接続**

| 選択肢 | 内容 | 評価 |
|---|---|---|
| A | `structure` の行を承認して実接続する | 不採用。D-1 は「`explain` の実測（D-8）の後に見直す」と決めており、実測は実機で人が行うもので未実施。§3.1 も「行のない用途は送らない」 |
| B | 現状のまま `structure` を借りる | 不採用。後で分析の下書きのために `structure` を承認すると、成果物のドラフトも気づかないうちに実接続になる |
| **C（採用）** | 専用の用途 `deliverableDraft` を作り、未承認の行として表に載せる。承認の条件と行の案をここに残す | 承認の判断が用途ごとに独立し、AI の接続設定の画面にも未承認の行として見える |

行の案（承認時に §3.1 に記載する下書き。**未承認**）: 接続先は Microsoft Foundry。送る情報は `explain` と同じ範囲（D-2 により internal を含む。人物は FR-219 の確認の後だけ。社外向けの表示では internal を除く）。有効の条件は `explain` と同じ（実接続の切替・中継の設定・単価・送信ごとの確認）。1 回の上限は、出力が 1 成果物で 5〜6 項目になるため出力 3,000 トークン程度を候補とする（PARAM は未決）。月の予算は D-3 の 1 つの枠。
**当初の昇格条件:** `explain` の実測と見直し、§3.1 への追加、利用者の承認。後の明示依頼により D-23 がこの用途の実接続を許可した。

**D-10 サンプルの数値の食い違い**

| 選択肢 | 内容 | 評価 |
|---|---|---|
| A | 文章に合わせて KPI の値を変える | 不採用。KPI は担当者・出典・期間を持つ記録で、文章は二次的な記述 |
| B | 文章だけを直す | 一度は直るが、利用者のデータで同じ食い違いが起きても気づけない |
| **C（採用）** | KPI を正として文章を直し、自動判定「数値の照合」を加える | 直した結果を、人ではなく判定が示せる。反例（「14 日」に戻す）で失敗することをテストで確認 |

直した箇所: 課題「回収サイクルが長い」の説明（68 日 → 現状 61 日、基準時点 68 日、目標 45 日）、議論の記録 rec-demo-1（14 日 → 16 日、2026 年度の月次平均）。照合は KPI と同じ単位の数値だけを見て、日付（「3 月 31 日」）と増減（「5 日短縮」）は除く。

**D-11 投資回収の上限と、ToDo 帯を自動で開く条件**

| 論点 | 選択肢 | 採用と理由 |
|---|---|---|
| 投資回収の数え方 | A. 投資額 ÷ 年間効果のまま／**B. 施策の開始から、構築期間を足す** | B。効果は最後の施策が終わってから出る前提（保守的）。サンプルでは最長 1.2 年程度で、既定の 3 年に収まる |
| 上限の値 | A. 3 年で固定／B. 業種ごとの表／**C. Project ごとに設定（既定 3 年）** | C。正しい値は顧客の投資基準で、アプリが決められない。B は根拠のある出典がない。既定値は「アプリの仮定」と画面に表示し、設定した人と日付を残す（0.5〜10 年） |
| 自動で開く条件 | A. 画面の高さ 900px 以上（従来）／B. 開かない／**C. 固定の領域が画面の高さの一定割合以内** | C（35%）。実測（Playwright）で、帯の見出しの下端が 173px、開いた一覧が 142px（固定の領域は計 315px）。占める割合は 1920×1080 の 100% 表示で 33%、1440×900 で 40%、1080p の 125% 表示で 43%。最初に考えた 40% では 1440×900 が 39.9% となり、数ピクセルの差で結果が変わるため、よく使われる画面の大きさから離れた 35%（境界は画面の高さ約 900px）にした。作業の領域は 65% 以上残る。結果は従来の 900px とほぼ同じだが、新しい規則は実際の高さを測るので、一覧の項目数や見出しの高さが変わっても追従する |

以下の §1〜§7 は、決定前の分析（選択肢と推奨）です。

### 0.2 D-12 Projectパックの生成（2026-11-10）

**要求定義書への反映の下書き（実装済み。FR・PARAM の番号は正本では未採番）**

**2026-11-15 の変更:** Foundry と GitHub Copilot の単価入力を不要とし、どちらの料金も不明として扱う。月予算は料金不明分の請求上限を保証しない。以下は当時の判断の記録。

- **C-03 §3.1 の行** 用途「Projectパックの作成（`packBuild`）」: 接続先 = Microsoft Foundry または GitHub Copilot SDK（利用者が設定で選ぶ）。送る情報 = 企業名・Project 名・目的・基準日・公式サイトの URL、中継が公式サイトから取得したページ本文、ニュースの見出し、利用者が添付した資料と調査メモ（D-2 により internal を含む）。アプリ内のほかのデータは送らない。有効の条件 = 実接続の切替（FR-132）＋選んだ接続先が中継に保存済み（Foundry はエンドポイント・デプロイ・キー、Copilot は CLI のサインインとモデル）＋単価の入力＋開始前に送信内容・データの所有者の承認・概算費用を利用者が確認。費用の上限 = 月 100,000 円（D-3 の枠）。
- **FR-311** 企業と Project の画面（起動時の選択画面・Project の管理）に「Projectパックを Copilot で作成」を置く。押すと必須（企業名・Project 名・目的・基準日）と任意（公式サイト・業種・重点・ニュースの利用・社内資料・調査メモ）の入力を出し、未入力の必須項目を最初から示す。開始すると、公開情報の取得 → 基盤 → 業務 → 検査と修正 → 検査済みパックの全 5 手法の分析 → 取得報告と保存を進捗バーと経過時間・費用とともに示し、中止できる。進捗バーは段階ごとの区切りを持ち、各区切りの幅は実測の所要時間比（`logs/workiq-bench/pipeline-*.json`。Work IQ ありでは資料の取得が約 4 割）で決める。資料の取得は公式サイト・ニュース・Work IQ の各取得が終わったときだけ進め（見かけだけの前進はしない）、取得元ごとの状態と、実行中の段階の経過時間を示す。検査に通ったProjectパックだけを、入力・取得した出典・生成記録・費用（`extensions.generation`）と取得報告（`extensions.collection`）とともに Project に保存する（取り込みと同じ全か無か）。5 手法の分析結果は Project 別の分析データとして保存する。分析画面を開いたときは、保存済みの結果を表示し、分析を再実行しない。同じ画面から AI の設定（接続先・キー・Copilot のモデル・単価・予算・実接続）を開ける。
- **受け入れの基準（案）** ① 出典（`source`）はアプリが取得・添付したものだけで、モデルが作った出典は捨てる ② 検査（verify）の誤りは、問題のある項目だけを最大 3 回（PARAM-006）直させ、残りは依存するものごと除外して記録する ③ 出典の本文に見つからない数値を「要確認」として示す ④ 失敗・中止のときは何も保存しない ⑤ 公開情報の取得は https・公開アドレスだけ（社内のアドレスに接続しない）⑥ 全 5 手法それぞれに全カテゴリの分析結果があり、画面を開くだけでは追加送信が起きない。
- **大きな分析入力の扱い（2026-12-09）** 検査済みパック自体が大きい場合、資料本文だけを縮めても `inputTooLarge` を防げない。5 手法の分析は、通常サイズなら従来どおり 1 回、大きければ分析対象の JSON と資料を欠落なく分割し、各部分の結果を手法ごとに統合する。同一項目の重複を除き、不足カテゴリのドラフト補完は統合後にだけ行う。単独の長文も元の位置と開始位置を保って分割し、JSON エスケープ後の文字数と日本語を含む推定トークン数の両方を各送信前に確認する。部分にない情報を「存在しない」と判断させない。全工程で、資料のサイズ調整後も上限を超える要求は送信しない。通常の送信回数の見積もりを超える分析分割があり得ることを開始前に表示し、全追加送信のトークンを既存の生成記録に残す。1 回 200,000 文字・入力 100,000 推定トークン、1 日 64 回の上限と既存の保存条件は変えない。
- **PARAM** PARAM-145 公式サイトから読むページ数 = 6（試行 10。そのうち Project の目的・重点の語をリンクに含むページは最大 2。ページ数の上限は D-19 のまま）。PARAM-146 1 回に送る資料と調査メモの文字数 = 40,000。PARAM-147 1 段階のエンティティ数 = 40、`packBuild` の 1 日の送信回数 = 64・入力 100,000・出力 32,000 トークン（D-15。以前は 16,000）。PARAM-148 1 回の作成の送信回数 = 最大 16（Work IQ なしは 8、Work IQ ありは追加取得の最大回数 r（1〜4。既定 3）に応じて 8＋2r。5 手法分析 1 回、失敗または JSON のない回答の再送 2 回を含む。D-15・D-18）。PARAM-149 1 回の送信のタイムアウト = 600 秒（D-15。以前は 300 秒）。

**選択肢と選んだ理由**

| 論点 | 選択肢 | 採用と理由 |
|---|---|---|
| 公開情報の根拠 | A. モデルの記憶 ／ B. モデルに Web を検索させる ／ **C. 中継が公式サイトとニュースを決まった手順で取得し、その本文だけを渡す** | C。A は出典 URL を作ってしまう。B は社内資料と同じセッションで検索語が外に出る（copilot-customer-pack-prompt.md の「2 回に分ける理由」と同じ問題）。C なら URL と取得日時が本物で、送るのは公開の URL だけ |
| 出典 | A. モデルに source を作らせる ／ **B. アプリが資料ごとに source を作り、モデルには id だけを使わせる** | B。モデルが作った source は捨て、それに頼る値は検査で除外される |
| 誤りの直し方 | A. パック全体を出し直させる ／ **B. 問題のある項目だけを置き換え・削除させ、残りは決まった規則で除外** | B。正しい項目に触れない（bas skill の規則）。出力が短く安い |
| Copilot の接続 | A. GitHub のトークンを中継に保存 ／ **B. Copilot SDK で CLI のサインインを使う** | B。秘密情報を増やさない。セッションはツールなし・システムプロンプト置換・呼び出しごとに削除 |
| 取得報告 | A. モデルに書かせる ／ **B. アプリが実際の中身から作り、「complete」は主張しない** | B。モデルの不足の説明は取り込み、説明がない区分は検査規則の必須項目を不足として示す |

**実データでの確認（2026-11-10）** GitHub Copilot（Claude Sonnet 5）と公開企業の公式サイトで実行し、検査に通ること・修正 0 回・作られた出典 0 件・根拠のない数値 0 件を確認した。公式サイトだけでは拠点（緯度・経度・能力が必須）・製品（単価が必須）・KPI の値が出典で埋まらないため、これらは「unavailable」と不足項目として報告される。値を増やすには社内資料か Microsoft 365 Copilot の調査メモを添える。

### 0.3 企業情報と Project の入力・Project 同士の関係（2026-11-10）

**要求定義書への反映の下書き（実装済み）**

- **FR-137〜139 の追記** 企業は「企業情報」（業種・公式サイト・企業メモ）を 1 社に 1 つ持ち、その企業のすべての Project で共通に使う。Project はProjectパック作成の入力（目的〈複数行〉・重点・基準日・調査メモ・情報源の設定・資料のファイル名）を持つ。管理画面は企業ごとに「企業情報 → Project の一覧（すべての入力を表示）→ Project 同士の関係」の順に表示し、企業情報と Project を編集・削除できる。Project のファイル（FR-139）には企業情報・入力・その Project にかかわる関係を含める。
- **関係** 種類は「同じ課題」「依存（向きあり）」「相関」の 3 つ。同じ企業の Project どうしだけ、1 組に 1 つ。依存の循環は登録しない。「同じ課題」でつながる Project はまとまりとして警告し、統合するかを人が決める（自動で統合しない）。
- **同じ業務課題の警告と統合（2026-11-11 追記）** 業務上の根拠（「同じ課題」の関係、名前・目的・重点の業務テーマ〈17 テーマの同義語・日英辞書〉、両方のProjectパックにある同じ課題・原因・KPI/OKR・施策・データ、文章の重なり）の点数を合計し、閾値以上の組み合わせを根拠とともに警告する。全 Project（3 つ以上）に共通するテーマ・項目は根拠から外す。統合は、比較・残す Project の選択・統合後の名前と目的の確認・起きることの表示・統合前の控え（JSON）・「顧客と合意した」の確認の後だけ行う。統合すると、入力をまとめ、関係を残す Project に付け替え（2 つの間・重複・循環になる関係は削除して表示）、統合される側のProjectパックと作業データを削除し、AI 利用記録を付け替え、統合の記録（名前・日付・根拠・元の入力）を残す Project に残す。「別の課題として確認済み」は組み合わせごとに保存し、根拠が増えたら再び警告する。依存・相関として登録した組み合わせは警告しない。
- **Projectパックは Project に 1 つ** パックがある Project の操作は「不足データを再取得」になり、前回の入力を読み込み、保存すると置き換える。
- **PARAM** PARAM-150 関係の候補を示す文章の類似度 = 0.2 以上（名前・目的・重点の 2 文字単位の重なり〈Jaccard〉。候補は最大 5 件）。
- **PARAM** PARAM-151 同じ業務課題として警告する根拠の強さ = 0.5 以上（0〜1）。
- **PARAM** PARAM-152 根拠 1 件の点数（上限）: 同じ課題の関係 0.5（0.5）／業務テーマ 0.25（0.5）／課題・原因 0.25（0.5）／KPI・OKR 0.2（0.4）／施策 0.15（0.3）／データ 0.1（0.2）／文章の重なり = 類似度（0.4、PARAM-150 以上のときだけ）。合計の上限 1。
- **PARAM** PARAM-153 「別の課題として確認済み」の組み合わせを再び警告する根拠の増加 = 0.25 以上。
- **PARAM** PARAM-154 Projectパックの 2 つの項目を同じとみなす名前の重なり = 0.6 以上（正規化した名前の 2 文字単位の Jaccard。一致・3 文字以上の包含も同じとみなす）。

**選択肢と選んだ理由**

| 論点 | 選択肢 | 採用と理由 |
|---|---|---|
| 企業情報の置き場所 | A. Project ごとに入力／**B. 企業に 1 つ、Project は参照** | B。同じ顧客で Project を作るたびに入力し直さない。直すと次の作成からすべての Project に使われる |
| 課題の関係の見せ方 | A. 企業と Project を 1 つの木にする／**B. 企業を中心に Project を円に並べ、関係を種類ごとの線（同じ課題=赤の太線、依存=青の矢印、相関=橙の破線）で示し、同じ内容を表でも示す** | B。企業と Project を混ぜず、「別の課題」と言われたものの重なりと依存が一目でわかる。色だけに頼らず線の形と表でも区別する |
| 関係の候補 | A. 生成 AI に判定させる／**B. アプリの決まった計算（文章の重なり）で候補だけを示す** | B。送信なし・費用なし・同じ入力なら同じ結果。判定は人がする（候補は関係ではない） |
| 同じProjectパックの 2 回目 | A. 別のパックとして追加／**B. 1 つを置き換え（不足データの再取得）** | B。Project とパックを 1 対 1 に保ち、どのデータで議論したかを迷わない |
| 同じ業務課題の判定 | A. 生成 AI に意味の近さを判定させる／**B. 業務テーマの同義語辞書とProjectパックの項目の一致を、決まった点数で合計する** | B。新しい AI の用途は C-03 の承認が必要（未承認）。送信・費用なし、同じ入力なら同じ結果、根拠を 1 つずつ示せるので顧客に説明できる。辞書にない言い方は見落とすため、判定は人が確かめる |
| 統合の実行 | A. 警告と同時に自動で統合／B. 統合せず関係だけ登録／**C. 根拠・比較・失うものを示し、「顧客と合意した」の確認後に統合** | C。統合はProjectパックと作業データの削除を伴い、元に戻すのは控えの JSON からだけ。誤統合の損失が大きいので、人の合意を必須にする |
| 統合した Project のProjectパック | A. 2 つのパックを結合／**B. 残す Project のパックを残し、統合後に再取得・作成する** | B。パックの結合は検証済みの構造を壊すおそれがある。まとめた目的で「不足データを再取得」すれば一貫したパックになる |

## 1. 残タスクの 3 つの種類

以下の残タスク評価は 2026-11-09 時点の履歴であり、生成 AI の用途別送信許可に関する結論は D-26 で置き換えられました。現行条件は要求定義書 C-03 と D-25・D-26 を参照してください。

残タスクは、前に進めるために必要なものが違う 3 種類に分かれます。

| 種類 | 進めるのに必要なもの | 件数 | 例 |
|---|---|---|---|
| **A. 決定が必要** | 利用者（と組織の契約担当）の判断 | 8 | C-03 の基準表、internal の扱い、予算の未決部分、契約確認の役割、中継の保護、旧設定の移行、削除と保持、実測の条件 |
| **B. 実装で完了できる** | 作業時間だけ | 6 | ユースケースの書き戻し、「Copilot の案」の反映先、2D の段階表示、被写界深度、CSP の実装、Windows の鍵ファイルの権限 |
| **C. 実機・人で測るしかない** | 機材・参加者・実際の接続 | 4 | KPI-1（実 LLM での生成時間）、4K・60 fps、実機のペン、利用テスト |

**種類 A の 8 件が決まるまで、生成 AI への送信は 1 件も有効になりません。** これは実装の不足ではなく、要求定義書が求めている状態です（C-03「未記載または未確定は既定無効」、§3.1）。

## 2. 決定どうしの依存関係と、決める順序

```mermaid
flowchart LR
  D2[D-2 internal・分類不明の扱い<br/>Q-119] --> D1[D-1 C-03 用途別の基準表<br/>Q-118]
  D3[D-3 予算の未決部分<br/>Q-051] --> D1
  D4[D-4 契約確認の役割と証跡<br/>Q-027・Q-054] --> D1
  D5[D-5 中継の保護<br/>Q-122] --> D1
  D6[D-6 旧設定の移行<br/>Q-058] --> D1
  D1 --> D8[D-8 実接続の実測<br/>Q-121]
  D7[D-7 削除と保持<br/>Q-120] -.独立.- D1
```

C-03 の表の 1 行は「提供者・送信データ・有効化条件・費用上限」の 4 欄でできています（§3.1 の表）。各欄を決める材料は次のとおりです。

| C-03 の欄 | 材料になる決定 |
|---|---|
| 送信データ | D-2（何を送ってよいか） |
| 費用上限 | D-3（単価・為替・按分） |
| 提供者 | D-4（契約を確認できた提供者だけ） |
| 有効化条件 | D-5（中継が安全に送れる）と D-6（どの接続設定を使うか） |

そのため、**D-1 を最初に議論しても埋まりません。** 推奨する順序は次のとおりです。

1. **D-2 と D-4**（何を・どこへ）。互いに独立なので同時に決められます。
2. **D-3**（いくらまで）。単価は D-4 の契約確認で得られます。
3. **D-5 と D-6**（どう送るか）。実装で閉じる部分が大きく、早く終わります。
4. **D-1**（用途ごとに 1 行ずつ許可するか）。
5. **D-8**（許可した行だけを実測）。
6. **D-7** はどの段階で決めてもかまいません（送信とは独立）。

## 3. 決定が必要なタスク（種類 A）

選択肢の評価は次の 4 つの軸で行います。

| 軸 | 意味 |
|---|---|
| 最悪の影響 | うまくいかなかったときに起こる最悪のこと（情報漏洩・費用超過・作業停止） |
| 取り消し | 後から元に戻せるか（送ってしまった情報は戻せない） |
| 既決との整合 | すでに回答済みの事項と矛盾しないか |
| 実装の費用 | 決定後の作業量 |

### D-1. 旧 C-03 用途別の基準表（履歴・D-26 で置換）

**現状**
- 15 の用途（議論の構造化、要約、提言、チャット、現状の説明、プレゼン作成、活用分析、Copilot で分析実行、AI 取り込み、ストーリー動画、接続テスト、顧客調査、ブランド調査、Projectパック生成など）のすべての欄が TBD です（§3.1 の表）。
- 利用者の回答（L1300）:「実サービスへの新たな送信は許可しない。接続テストを含め既定無効を維持する」。許可した行はまだありません。
- 実装: `src/ai/policy.ts` の `C03_TABLE` は全行 TBD です。送信の判定は 2 か所で止まります。
  - ブラウザー側: `src/ai/gate.ts` の `evaluateGate`
  - 中継側: `server/relay.ts` の `relayAiDecision`

**未決**: どの用途を、どの提供者で、何を送り、どの条件で、いくらまで許可するか。

**選択肢**

| 選択肢 | 内容 | 最悪の影響 | 取り消し | 既決との整合 | 実装の費用 |
|---|---|---|---|---|---|
| ① 全用途を一括で許可 | 15 行を同じ条件で埋める | 高: 送る量が最も多く、internal の混入や費用の超過が全用途で起こりうる | 不可（送った情報は戻らない） | **不整合**: C-03 は「用途・提供者の組合せごとに判断」（§3.1） | 小 |
| ② 低リスクの 1 用途から段階的に許可 | 最初に 1 行だけ許可し、実測（D-8）と監査の後に次の行へ進む | 低: 影響が 1 用途に限られる | 行を TBD に戻せば次の送信から止まる | 整合: 行ごとの判断。Q-001 の「了承を得た案件だけ」とも合う | 中: 行ごとに受入テストを追加 |
| ③ 当面すべて不許可（現状維持） | 表を TBD のままにする | なし（送信ゼロ） | 不要 | 整合（L1300 の現在の回答そのもの） | なし |
| ④ ローカルの LLM に限って許可 | 端末内のモデルだけを提供者として許可 | 低: 端末外に出ない | 可 | **要確認**: §3.1 の候補にない提供者。C-05 の推奨構成に含まれない | 大: 新しい提供者の実装と品質の検証 |

**推奨: ③ を当面続け、D-2〜D-6 が決まったら ② に移る。**

**最初の 1 行の候補は「現状の説明」（`explain`、FR-274）を、Microsoft Foundry で、`shareable` の情報だけ送る行**です。理由は次の 4 つです。
1. 数値の上限がすでに決まっている唯一の用途です。1 日 30 回、入力 8000・出力 1500 トークン、間隔 5 秒（Q-050、L1308）。費用の最大値を計算できます（D-3 の例を参照）。
2. 入力は画面に表示しているデータで、自由入力の文章ではありません。そのため、送る内容を事前に列挙できます。チャット（`chat`）は利用者が自由に書いた文章を送るため、内容を事前に確定できず、後回しにします。
3. AI が使えないときの代替説明が、すでに実装されています（FR-277）。止めても機能が失われません。
4. Foundry への `internal` 送信の禁止は、すでに決まっています（Q-055、L1351）。送信データの欄の半分はすでに確定しています。

**② の各段階で行を戻す条件**（運用の案）
- 予算の警告（80%）に月内で 2 回達した。
- internal の混入をテストで 1 件でも検出した。
- 提供者の契約条件（データ保持・学習への利用）が変わった。

**決定後に変更する場所**
- `src/ai/policy.ts` の `C03_TABLE` の該当行と、`openQuestions` を空にすること。
- 中継に転送処理を追加します（`server/relay.ts`。現在は承認された行でも `liveNotImplemented` で拒否）。
- 要求定義書 §3.1 の表。

**受入テスト**（決定どおりであることを第三者が確かめる方法）
- 許可した 1 行だけが `evaluateGate().allowed === true` になり、残り 14 行は `c03NotApproved` のままであること。
  - `tests/ai-core.test.ts` には、架空に承認した行で同じ形のテストがすでにあります（L1300「架空承認は実許可ではない」）。
- 中継に送る要求の本文に、`internal` の id と、internal の出典を引用する項目が含まれないこと。スタブの提供者で実際の HTTP 本文を検査します。
- 予算の停止（100%）の後は、提供者への呼び出しが 0 回であること。

### D-2. internal・分類不明・派生情報の送信（Q-119）

**現状**
- Foundry への `internal` 送信は禁止で確定しています（Q-055、L1351）。
- 分類不明の情報と internal 由来の派生情報は「確認できるまで外部送信不可」と決まっています。Foundry 以外への internal 送信にも新たな許可はありません（L1301）。
- 実装: `src/ai/redact.ts` の `selectOutbound` は、internal の項目と、internal の出典を引用する項目を除外します（`tests/ai-core.test.ts` で確認済み）。

**未決**
- 「確認できる」の条件、確認の方法と確認者。
- 送信先別の可否表。

**選択肢**

| 選択肢 | 内容 | 最悪の影響 | 取り消し | 既決との整合 | 実装の費用 |
|---|---|---|---|---|---|
| ① 送信は `shareable` に明示的に分類された項目だけ（許可リスト） | 分類が `shareable` で、かつ出典がすべて `shareable` の項目だけを送る。それ以外はすべて送らない | 低: 漏洩の経路が「誤って shareable に分類した」場合だけになる | 可（分類を直せば次から送らない） | 整合: L1301 の「確認できるまで不可」を、分類の付与を確認とみなす形で具体化 | 小: 現在の `selectOutbound` とほぼ同じ |
| ② 除外リスト（internal と分類不明だけを除外） | 分類がない項目も送る | 中: 新しいデータ型で分類を付け忘れると送ってしまう | 不可 | **不整合**: 分類不明は不可（L1301） | 小 |
| ③ 送信の直前に、データ責任者が 1 件ずつ承認 | 毎回の送信に人の承認を入れる | 低 | 可 | 整合 | 大: 運用の負担が大きく、会議中に使えない（§4 のファシリテーターは「即時」） |
| ④ 要約・匿名化してから送る | internal の内容を要約して送る | 中〜高: 要約から元の情報を推測できる（L1301 が検証を求める「要約経由の漏出」） | 不可 | **不整合**: 派生情報は不可（L1301） | 大 |

**推奨: ①（shareable の許可リスト）。**

理由は次のとおりです。
- 既決の 2 つ（Q-055 の internal 禁止、Q-119 の分類不明・派生の禁止）を同時に満たす最も単純な規則です。
- 「確認」の手段を **Projectパックでの分類の付与**（FR-117、データ責任者が付与）に一本化できます。付与の記録はProjectパックのファイル（Git の外。C-02）に残るので、追加の仕組みも要りません。
- ③ は安全ですが、会議中の即時性（§4 のファシリテーター）を損ないます。①で不十分と分かったときの追加策に回します。

**実装の補足**: 現在の `selectOutbound` は ② に近い形です（`classification === 'internal'` で除外）。スキーマが `classification` を必須にしているため、現状では分類不明の項目は存在しません。それでも将来、任意項目（`extensions`）経由で文章を送る機能が増えると穴になります。①に決まったら、判定を「`shareable` のときだけ送る」に反転してください。

**受入テスト**
- 分類がない・未知の値・`internal` の出典を引用している項目が、送信の候補から 0 件になること。
- 公開情報と internal が混ざった文（例: 用語集の説明に社外秘の数値が入っている）が、送信本文に現れないこと。
- 非表示の項目も除外されること（L1301 の検証の観点）。

### D-3. 予算の未決部分（Q-051）

**現状**（L1309）
- 確定: 月の総予算 10 万円、警告 80%、停止 100%、チャットの費用を合算、日本時間の暦月、本アプリの費用を Project 横断で合算、円・税込で表示。
- 実装: `src/ai/budget.ts`。日本時間の暦月は `jstMonth`、警告と停止は `checkBudget` で、テスト済みです。

**未決**
1. 固定費・共有費の按分
2. 為替換算
3. 確認済みの単価
4. PARAM-117（総予算）と PARAM-120（Copilot で分析実行の予算、どちらも 10 万円）を 1 つの枠にするか、別枠にするか
5. 複数端末の合算の要否

**選択肢と推奨**

| 論点 | 選択肢 | 推奨 | 理由 |
|---|---|---|---|
| 4. 1 つの枠か別枠か | ① 1 つの枠（合計 10 万円）／② 別枠（合計 20 万円）／③ 内枠（総額 10 万円のうち分析実行は X 円まで） | **③ 内枠** | ② だと最悪で月 20 万円になり、「月の総予算」（PARAM-117）という名前と矛盾します。① では分析実行が総額を使い切り、他の用途（現状の説明）が止まる恐れがあります。③ なら上限は 10 万円のまま、用途間の食い合いも防げます。X の値は利用者が決めます |
| 2. 為替 | ① 請求書の円額を正とし、事前の見積りは保守的な固定レートで計算／② 毎日の実勢レート | **①** | ローカル完結（C-01）のアプリが為替 API に接続すると、新しい外部送信先が増えます（Q-122 の許可リストが広がる）。見積りは安全側に倒し、実際の額は Azure の請求（円）と突き合わせます |
| 1. 固定費・共有費 | ① 本アプリに専用のデプロイだけを数え、共有費は按分しない／② 使用量に比例して按分 | **①** | 按分の規則は組織の会計の判断で、アプリでは決められません。専用デプロイにすれば按分の問題そのものが消えます。D-4 の契約確認で「専用デプロイを使う」を条件にしておくのが簡単です |
| 3. 単価 | ① 設定画面で利用者が入力し、未入力なら送信 0 回／② 既定値を同梱 | **①** | ストーリー動画ではすでに同じ方式です（Q-065、L1311、PARAM-130）。同梱の既定値は古くなり、L1309 の「仮定の単価で上限を保証したと扱わない」に反します |
| 5. 複数端末 | ① 端末ごとに集計し、表示に「この端末だけの集計」と明記／② サーバーで合算 | **①**（Azure 側で上限を別途設定） | ② は外部のサーバーが必要で、C-01（外部サーバーなし）に反します。端末をまたぐ上限は、提供者側の予算アラートやクォータで担保するのが確実です |

**費用の最大値の計算例**（単価は**架空の例**で、確認済みの値ではありません）

入力 300 円／100 万トークン、出力 1,200 円／100 万トークンと仮定すると、「現状の説明」の上限いっぱいの使い方で次のようになります。

- 1 回あたり: 8,000 × 300 / 1,000,000 + 1,500 × 1,200 / 1,000,000 = 2.4 + 1.8 = **4.2 円**
- 1 日あたり: 30 回 × 4.2 円 = 126 円
- 31 日の月: **3,906 円**（総予算 10 万円の約 4%）

実際の単価で同じ計算をすれば、D-1 の「費用上限」欄の根拠になります。

**受入テスト**
- 内枠を超えた分析実行が止まり、同じ月の現状の説明は動くこと。
- 単価が未入力のときは送信 0 回になること（ストーリー動画と同じ）。
- 月をまたぐと集計が 0 に戻ること（`tests/ai-core.test.ts` で確認済み）。

### D-4. 契約確認の役割と証跡（Q-027・Q-054、提案 P-02）

**現状**
- 「顧客データの実接続前に契約条件を担当者が確認・記録し、TBD の連携は解消まで有効化しない」が決まっています（L1336、L1348）。
- 役割の案（P-02、L1491）:
  - 連携管理担当: 契約・規約の版、費用、SLA、制限、変更通知を確認する。
  - データ責任者: 送信内容、保持・学習への利用、個人情報を確認し、送信範囲を承認する。
- 外部連携カタログ `docs/integration-catalog.md` と検査コマンド `npm run integrations:check` は実装済みです。

**未決**: 実際の担当者、証跡の置き場所、P-02 の承認。

**選択肢**

| 選択肢 | 内容 | 最悪の影響 | 既決との整合 | 運用の負担 |
|---|---|---|---|---|
| ① P-02 のとおり 2 つの役割（別の人） | 契約の確認と送信範囲の承認を別の人が行う | 低: 1 人の見落としを、もう 1 人が拾える | 整合 | 中 |
| ② 1 人で両方 | 小さな組織向け | 中: 1 人の見落としがそのまま通る | 整合（役割の数の指定はない） | 小 |
| ③ 確認を省き、提供者の標準の規約を前提にする | — | 高: 学習への利用・保持期間を確認しないまま顧客データを送る | **不整合**（L1336「確認・記録」） | なし |

**推奨: ①。ただし 1 人しかいない組織では ② を認め、記録に「兼務」と明記する。**

理由:
- 契約の条件（費用・SLA）と、送るデータの範囲（個人情報・社外秘）は、確認に必要な知識が違います（調達・法務と、データの持ち主）。分けると見落としが減ります。
- ただし、人数の制約で使えなくなる規則は守られません。兼務を明記して許すほうが現実的です。

**証跡の置き場所**: P-02 ⑤ の 2 案のうち、**`docs/integration-catalog.md` の各連携の行**を推奨します。
- 検査コマンドがすでにその表を読み、必須列の欠落と秘密情報の混入を検出します（`scripts/bas.ts integrations check`）。列を足すだけで、「確認済みでない連携」を機械的に検出できます。
- 付属表を別に作ると、2 つの表の食い違いを検査する仕組みが別に必要になります。

**決定後に変更する場所**
- `docs/integration-catalog.md` に列を追加します（`契約の版`、`確認日`、`確認した役割`、`状態 TBD／確認済み`）。
- 検査で、`状態 = 確認済み` でない連携が C-03 の許可行に使われていればエラーにします。

**受入テスト**: 1 項目でも TBD が残る連携を C-03 の行で許可すると、`integrations check` が終了コード 1 になること。

### D-5. 中継の保護（Q-122、提案 P-05）

**現状**
- 回答（L1304）で、loopback 限定、Origin／Host の完全一致、起動ごとのトークン、入力検証、CSP、外向き接続先の許可リストを具体化することが決まっています。ワイルドカードや承認のない例外は使いません。
- 具体値は P-05（L1494）で、承認待ちです。

**今回直したこと**: 起動ごとのトークンは方針が決まっていたのに、実装が固定値 `'1'` でした。今回の作業で次のように直しました。
- 起動ごとに 32 バイトの乱数で作り（`server/relay.ts` の `newRelayToken`）、同じ配信元の loopback のページにだけ `/relay/session` で渡します。
- ブラウザーのメモリだけに持ち、保存領域には残しません（`src/modules/ai/relayClient.ts`）。
- `/relay/session` 以外のすべての経路で検査し、比較は定数時間で行います（`timingSafeEqual`）。
- `tests/ai-relay.test.ts` で「トークンなし・固定値・別の起動のトークン・1 文字違い」をすべて拒否することを確かめました。`e2e/ai.spec.ts` では、実際のブラウザーでの受け渡しを確かめました。

**未決と選択肢**

| 論点 | 選択肢 | 推奨 | 理由 |
|---|---|---|---|
| `::1`（IPv6 の loopback）を許すか | ① 許す／② `127.0.0.1` だけ | **② 127.0.0.1 だけ** | アプリは `127.0.0.1` で待ち受けているため（`vite.config.ts`、起動スクリプト）、`::1` から接続が来ることは通常ありません。使われない入口は閉じるのが原則です。現在の実装は `::1` を受け付けています（`server/relay.ts:29`）。承認されれば 1 行の変更です |
| Host の `localhost` を許すか | ① 許す／② `127.0.0.1:<ポート>` の完全一致だけ | **② 完全一致だけ** | `localhost` は OS の設定で別のアドレスに解決されることがあります。完全一致なら DNS リバインディングの対策が単純になります。現在の実装は `localhost` を許し、ポートも照合していません（`server/relay.ts:30`） |
| Origin がない要求 | ① 拒否／② Fetch Metadata が `same-origin` か `none` なら許す | **① 拒否**（GET の `/relay/session` も含む） | P-05 ③ の案どおりです。現在の実装は Origin がなくても許しています（`isSameOrigin`）。ただし、同じ配信元からの GET には、ブラウザーが Origin を付けません。**① にするなら、トークンの取得を POST にする必要があります**（実装の小さな変更） |
| CSP | ① P-05 ⑥ の案（`default-src 'self'` ほか）／② 例外を足した案 | **① に `style-src 'self' 'unsafe-inline'` と `img-src 'self' data: blob:` を加えたもの** | Fluent UI（Griffel）は実行時にスタイルを挿入し、インクの PNG 出力や 3D は `data:`／`blob:` を使います。P-05 の案のままでは画面が崩れます。地図は同梱の TopoJSON で、外部のタイルを使わないため、外部の例外は**不要**です。この 2 つの例外は承認が必要です（L1304「承認のない例外は使わない」） |
| 外向き接続先の許可リスト | — | **空のまま**（D-1 で許可した提供者のエンドポイントだけを足す） | P-05 ⑦ のとおりです |

**受入テスト**
- `::1`、`localhost`、Origin のない要求、別のポートの Host が 403 になること。
- CSP の違反が、全画面の E2E で 0 件であること。`securitypolicyviolation` イベントを集めて検査します。

### D-6. 旧設定の移行（Q-058、提案 P-01）

**現状**
- 回答（L1400）: 保存済み設定を勝手に削除せず、新たな自動有効化も行いません。具体案は P-01（L1490）で、承認待ちです。
- 今回の実装には旧形式の設定がありません。新しく作った AI 設定（現在は `AiSettingsDialog` の 1 か所）は最初から共通の接続（FR-275）だけを使います。

**選択肢**

| 選択肢 | 内容 | 推奨 | 理由 |
|---|---|---|---|
| ① P-01 をそのまま承認 | 旧設定は読むだけ。移すのは利用者の操作だけ。移した後も無効のまま | **推奨** | 既決（削除しない・自動で有効にしない）を最も素直に満たします。このリポジトリには旧設定がないため、移行の処理は「旧設定なし」の 1 状態で終わり、実装の費用はほぼありません |
| ② 移行を省く | 旧設定を無視する | — | 他の環境に旧設定がある場合、利用者が設定を失ったと感じます。既決の「削除しない」の趣旨に反します |

**受入テスト**: P-01 ⑦ の 4 状態（旧のみ・共通のみ・両方で食い違い・どちらもなし）で、外部への呼び出しが 0 回であること、自動で有効にならないこと、旧設定が残ること。

### D-7. 削除と保持（Q-120、提案 P-03）

**現状**
- 回答（L1302）: 新たな自動削除・実データの削除は行いません。
- 実装:
  - Project を削除すると、その Project の localStorage のキーと、インクの IndexedDB のデータを消します（`src/state/projects.ts` の `deleteProject` と `onProjectDeleted`。`tests/projects.test.ts` で確認済み）。
  - 費用の記録（`bas.ai.ledger`）は Project の外にあり、Project を消しても残ります。

**選択肢**（対象ごとの保持期間）

| 対象 | 推奨 | 理由 |
|---|---|---|
| 費用の集計（日付・用途・トークン数・概算費用） | **13 か月保持**し、内容（プロンプト・回答）は含めない | 当月の上限の判定には当月分があれば足ります。前年同月と比べられるよう 13 か月とします。内容を持たないので、漏洩の影響は小さくなります（P-03 の共通の案） |
| Project とその分析・ワークスペース | 利用者が削除するまで保持（自動削除なし） | 既決（L1302） |
| 調査キャッシュ | 有効期限 30 日（PARAM-004）を過ぎても**自動では消さず**、`build` で再調査を提案する | 既決の「自動削除なし」に合わせます。現在の実装もこの動作です |
| エクスポートした成果物 | アプリの管理の外（利用者のファイル） | アプリから削除できない対象は、削除の規則の対象外とすると明記します |
| バックアップ | アプリでは作らない | 端末の保護は利用者の責任です（C-01、Q-040 B） |

**受入テスト**: Project の削除後、その Project の scope のキー・IndexedDB のレコードが 0 件で、費用の集計は残ること（前半は確認済み）。

### D-8. 実接続の実測の条件（Q-121、提案 P-04）

**現状**
- 回答（L1303）: 初期 2 社、p50 と最大値で集計し、実接続の測定後にだけ達成とみなします。スタブの結果は証拠にしません。
- 具体案は P-04（L1493）で、承認待ちです。

**推奨: P-04 をそのまま承認し、次の 1 点だけ補う。** 60 fps の判定に、PARAM-065（移動・リサイズ中は 30 fps 以上）との関係を明記します。

**補う内容と理由**: P-04 ⑥ の「p50 が 16.7 ms 以下で、33.4 ms を超えるフレームがない」は 60 fps の判定です。一方で、PARAM-065 は移動・リサイズ中に 30 fps 以上を求めています。

| 操作 | 判定に使う値 |
|---|---|
| 移動・リサイズ | PARAM-065（30 fps、フレーム間隔 33.4 ms 以下） |
| 3D の表示と演出 | KPI-5（60 fps、PARAM-007） |

操作ごとに判定に使う値を分けて書かないと、同じ測定で合否が食い違います。

**今回の環境での参考値**（証拠ではありません）: ヘッドレスの Chromium（SwiftShader）では、3D の地図で約 27 fps でした。GPU のある実機での測定が必要です。

**測定の条件を固定すべき実例**: ライブフィードの負荷試験（毎秒 20 件 × 8 秒、`e2e/motion-feed.spec.ts`）を 2026-11-09 に同じ PC で流した結果です。

| 条件 | 描画できた件数 | p95 | 判定 |
|---|---|---|---|
| E2E を 6 並列で同時に実行（3D のソフトウェア描画を含む） | 108 件 | 54.3 ms | 不合格（期待 128 件以上） |
| 単独で 3 回 | 158〜162 件 | 20.7〜31.5 ms | 3 回とも合格 |

同じコードでも、同時に動く処理によって合否が変わります。P-04 ② の「基準端末を 1 台に固定し、環境を記録する」に、**測定中は他の負荷を流さない**を加えることを推奨します。

## 4. 実装で完了できるタスク（種類 B）

| ID | タスク | 選択肢 | 推奨 | 理由 |
|---|---|---|---|---|
| I-1 | 議論のエクスポートから復元するとき、ユースケースを書き戻す | ① 書き戻す（同じ id は上書き、新しい id は追加）／② 書き戻さず、取り込み候補として一覧で示す | **②** | エクスポートした後に、ユースケース画面で編集されている場合があります。自動で上書きすると利用者の作業が消えます（§5「変更と取消」）。候補として示し、選んだものだけを取り込みます |
| I-2 | 「Copilot で分析実行」で反映した案を、既存の画面に表示する | ① 各画面が上書きデータを読んで表示を差し替える／② 画面には「AI の案を反映済み」の印と差分だけを表示する | **②** | Projectパックの元の値（出典つき、FR-115）と、AI の案（出典なし、FR-116 の作成者 `ai`）が見分けられなくなると、FR-050（顧客の決定と AI の提案の区別）に反します |
| I-3 | 2D の段階表示（FR-035、SHOULD） | ① 地図・ガント・表に LOD を入れる／② 見送る | **①（地図だけ）** | 件数の多い拠点のサンプルでは、地図で名前のラベルが重なります。ガントと表は件数が少なく、効果が小さいです |
| I-4 | 被写界深度（FR-067、任意） | ① 後処理で実装／② 見送る | **② 見送る** | 任意の項目です。ヘッドレスでの 27 fps を見ると、後処理を足すと KPI-5（60 fps）の達成をさらに難しくします。GPU 実機での測定（D-8）の後に再評価します |
| I-5 | CSP の実装 | — | D-5 の承認後に `index.html` へ追加 | 例外の承認が必要です（D-5） |
| I-6 | Windows での鍵ファイルの保護 | ① `icacls` で本人だけに制限／② Windows の DPAPI で鍵を保護 | **②** | DPAPI はログオンしている利用者の資格情報で鍵を保護します。ファイルをコピーしても別の利用者・別の PC では開けません。① はファイルのコピーを防げません。Node から DPAPI を呼ぶには小さなネイティブ部品か PowerShell の呼び出しが必要で、依存の追加（C-06 のライセンス確認）を伴います |

## 5. 実機・人で測るしかないタスク（種類 C）

| ID | タスク | 前提 | 推奨の進め方 |
|---|---|---|---|
| M-1 | KPI-1（Projectパックの生成から起動まで 6 分以内、中央値 4 分） | D-1 で `packBuild` の行を許可 | P-04 の条件で 2 社 × 10 回。現在の決定的な生成では `build` は約 0.1 秒で、LLM の時間がそのまま KPI-1 の大部分になります |
| M-2 | 4K・60 fps（KPI-5） | GPU のある PC | D-8 の判定で、3D の 4 タブと演出の強度ごとに測ります |
| M-3 | 実機のペンと複数指のタッチ | Surface などのペン対応の端末、iPad の Safari（NFR-ENV-001） | インクの E2E と同じ操作を手動で行い、録画を証跡にします |
| M-4 | 利用テスト（F-3.4.2） | 参加者 5〜8 名 | [usability-test.md](usability-test.md) の計画どおりに行います |

## 6. 今回の監査で見つけて直した食い違い

| 食い違い | 根拠 | 修正 | 確認 |
|---|---|---|---|
| 出力 1500 トークン・入力 8000 トークン・間隔 5 秒・1 日 30 回（PARAM-113〜116）を、**全用途に**当てていた。そのため、プレゼンテーションの作成（PARAM-132 = 4000）の要求が必ず拒否されていた | 要求定義書 §3.1「これらを表の全用途に適用すると推定しない」 | 用途ごとの上限 `PER_USE_LIMITS` を作成（`src/ai/policy.ts`）。現状の説明は 4 つの上限、チャットは 1 日の回数だけ、プレゼンテーションは出力 4000。月の予算はすべての用途に適用 | `tests/ai-core.test.ts`「applies PARAM-113〜116 only where decided」 |
| 起動ごとのトークンが決まっていたのに、固定値 `'1'` だった | L1304 | D-5 のとおり | `tests/ai-relay.test.ts`、`e2e/ai.spec.ts` |

## 7. 決めないと何が起こらないか

| 決まらないもの | 止まっていること |
|---|---|
| D-1〜D-6 | 生成 AI のすべての実接続（現状の説明・チャット・Copilot で分析実行・プレゼン作成・ストーリー動画・AI 取り込み・顧客調査）。機能はすべてモックで動いています |
| D-8 | KPI-1・KPI-5 の「達成」の判定 |
| D-7 | 削除の規則の文書化（実装はすでに自動削除なしで動いています） |
