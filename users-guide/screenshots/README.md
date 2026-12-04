# ユーザーガイド画面キャプチャ一覧

掲載画像は実際に起動したBASをPlaywright Chromiumで撮影したPNGです。Windows上で撮影し、架空の組み込みサンプルまたは説明専用の「サンプル商事」Projectのみを使用しました。

| 画像 | 内容 | 説明章 |
|---|---|---|
| [01-setup-launch-screen.png](01-setup-launch-screen.png) | 起動直後の「企業と Project を選ぶ」画面（番号 1〜11） | [第1章](../01-setup.md) |
| [01-setup-ai-provider.png](01-setup-ai-provider.png) | AI 設定の接続先の選択 | [第1章](../01-setup.md) |
| [01-setup-ai-foundry-entra.png](01-setup-ai-foundry-entra.png) | Microsoft Foundry ＋ Microsoft Entra ID のサインイン（ボタンを枠で強調） | [第1章](../01-setup.md) |
| [01-setup-ai-copilot.png](01-setup-ai-copilot.png) | GitHub Copilot SDK のサインイン状態とモデルの確認（ボタンを枠で強調） | [第1章](../01-setup.md) |
| [02-screen-layout.png](02-screen-layout.png) | 画面上部・左側メニュー・本文の配置（番号 1〜16） | [第1章](../01-setup.md)、[第2章](../02-orientation.md#共通画面の読み方) |
| [02-main-screen.png](02-main-screen.png) | メイン画面の戦略マップ（番号 1〜12） | [第2章](../02-orientation.md#メイン画面の見方) |
| [02-deliverables.png](02-deliverables.png) | ステップの成果物と ToDo（番号 1〜9） | [第2章](../02-orientation.md#ステップの成果物とtodo) |
| [03-company-project.png](03-company-project.png) | 企業と Project の管理画面（番号 1〜13） | [第3章](../03-projects.md) |
| [04-analysis.png](04-analysis.png) | 分析（SWOT）の入力と結果（番号 1〜6） | [第4章](../04-analysis-kpi.md) |
| [04-kpi.png](04-kpi.png) | KPI と OKR の定義（番号 1〜5） | [第4章](../04-analysis-kpi.md) |
| [05-discussion.png](05-discussion.png) | 論点と議論の記録（番号 1〜12） | [第5章](../05-discussion.md) |
| [06-catalog.png](06-catalog.png) | データカタログとユースケースの対応表（番号 1〜6） | [第6章](../06-data-catalog.md) |
| [06-catalog-import.png](06-catalog-import.png) | 企業データカタログの取り込みと突合（番号 1〜8） | [第6章](../06-data-catalog.md) |
| [07-simulation.png](07-simulation.png) | To-Be の価値シミュレーション（番号 1〜9） | [第7章](../07-real-data-pack.md#to-be-の価値シミュレーションの読み方)、[第8章](../08-meetings-and-backup.md) |
| [09-export.png](09-export.png) | 議論のエクスポート（番号 1〜10） | [第8章](../08-meetings-and-backup.md#議論をエクスポートする) |
| [10-unblock-zip.png](10-unblock-zip.png) | zip のプロパティの「許可する」（枠で強調） | [第10章](../10-other-organizations.md) |
| [10-check-report.png](10-check-report.png) | 事前チェック（`--check`）の結果 | [第10章](../10-other-organizations.md) |
| [10-started.png](10-started.png) | 起動したときのウィンドウ | [第10章](../10-other-organizations.md) |
| [10-shortcut.png](10-shortcut.png) | `node.exe` へのショートカットのリンク先（枠で強調） | [第10章](../10-other-organizations.md) |
| [10-ai-entra-signin.png](10-ai-entra-signin.png) | ポータブル版の AI 設定で Microsoft Entra ID のサインイン（ボタンを枠で強調） | [第10章](../10-other-organizations.md) |
| [10-ai-workiq-cli.png](10-ai-workiq-cli.png) | Work IQ の接続方法「この PC の Work IQ CLI」（枠で強調） | [第10章](../10-other-organizations.md) |
| [10-network-check.png](10-network-check.png) | ネットワークの確認の結果（枠で強調） | [第10章](../10-other-organizations.md) |

### 番号つき画像（12 枚）の撮影条件と作り直し方

`01-setup-launch-screen.png`、`02-*.png`〜`07-simulation.png`、`09-export.png` の 12 枚は 2026-12-05 に `npm run guide:screenshots:users` で撮影しました。条件は次のとおりです。

- 新しい作業データ（このための保存先）で起動し、組み込みのデモ（サンプルデータ）と、説明用の企業「サンプル商事」の Project だけを使います。顧客の実データ、認証情報、外部サービスの画面は含みません。
- 日本語UI、ダークのテーマ、動きを減らす（reduced motion）、幅 1440 CSS px。生成AIには接続しません。
- 丸い番号は画像に重ねた注記です。番号の意味は、掲載している章の表で説明します。

画面を変えたときは、同じコマンドで作り直します。一部だけ作り直すときは `node scripts/user-guide-screenshots.ts --only 04-kpi.png,09-export.png` のように指定します（アプリをビルドし、ポート 4395 で一時的に起動して撮影します）。

注意: ニュース、生成時刻など動的な値は撮影の後に変化することがあります。サンプルの数値は出典のある実績データではありません。

### その他の画像

`01-setup-ai-*.png` の3枚は 2026-11-27 に、新しく準備した BAS フォルダー（作業データなし）を `run.cmd` で起動し、日本語UI・1280 × 800 CSS px で撮影しました。サインイン前の状態で、アカウントやテナントの情報は含みません。

`10-*.png` の7枚は 2026-11-29 に、`node scripts/guide-screenshots-locked-down.ts --zip <ポータブル zip> --workiq <workiq.exe>` で撮影しました。zip（`win-arm64`、Copilot 部品なし）を `C:\Users\Public\BAS-guide` にインターネットから来た印付きで置き、エクスプローラーのプロパティ画面、実際の `--check` と起動の出力、展開した BAS の AI 設定（日本語UI・1280 × 800 CSS px、サインイン前）を撮影しています。

**前:** [ユーザーガイド目次](../README.md)

**次:** [第1章 Windowsのセットアップ・起動・終了](../01-setup.md)
